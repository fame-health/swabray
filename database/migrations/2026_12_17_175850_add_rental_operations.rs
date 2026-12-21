use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(tx, "
        ALTER TABLE users ADD COLUMN staff_branch_id bigint REFERENCES rental_branches(id), ADD COLUMN whatsapp varchar(16);
        CREATE TABLE rental_vendors (
            user_id bigint PRIMARY KEY REFERENCES users(id), name varchar(100) NOT NULL,
            branch_id bigint NOT NULL REFERENCES rental_branches(id), status text NOT NULL DEFAULT 'pending'
            CHECK(status IN ('pending','approved','rejected'))
        );
        ALTER TABLE rental_products ADD COLUMN vendor_id bigint REFERENCES rental_vendors(user_id);
        CREATE TABLE rental_blocks (
            id bigserial PRIMARY KEY, user_id bigint NOT NULL REFERENCES users(id), reason text NOT NULL,
            actor bigint NOT NULL REFERENCES users(id), blocked_at bigint NOT NULL, lifted_at bigint
        );
        CREATE UNIQUE INDEX rental_active_block ON rental_blocks(user_id) WHERE lifted_at IS NULL;
        CREATE TABLE rental_units (
            id bigserial PRIMARY KEY, product_id bigint NOT NULL REFERENCES rental_products(id),
            retired boolean NOT NULL DEFAULT false, condition text NOT NULL DEFAULT 'Baik',
            serviced boolean NOT NULL DEFAULT false
        );
        CREATE INDEX rental_units_product ON rental_units(product_id);
        INSERT INTO rental_units(product_id) SELECT id FROM rental_products CROSS JOIN LATERAL generate_series(1,stock);
        CREATE FUNCTION sync_rental_units() RETURNS trigger LANGUAGE plpgsql AS $sync$
        DECLARE delta integer := NEW.stock - coalesce(OLD.stock,0);
        BEGIN
            IF delta > 0 THEN
                INSERT INTO rental_units(product_id) SELECT NEW.id FROM generate_series(1,delta);
            ELSIF delta < 0 THEN
                UPDATE rental_units SET retired=true WHERE id IN (
                    SELECT id FROM rental_units u WHERE product_id=NEW.id AND NOT retired AND NOT serviced
                    AND NOT EXISTS (SELECT 1 FROM rental_assignments a JOIN rental_bookings b ON b.id=a.booking_id
                        WHERE a.unit_id=u.id AND b.status IN ('checked_in','in_use'))
                    ORDER BY id DESC LIMIT -delta
                );
                IF (SELECT count(*) FROM rental_units WHERE product_id=NEW.id AND NOT retired) <> NEW.stock THEN
                    RAISE EXCEPTION 'Unit masih digunakan';
                END IF;
            END IF;
            RETURN NEW;
        END $sync$;
        CREATE TRIGGER rental_units_sync AFTER INSERT OR UPDATE OF stock ON rental_products
            FOR EACH ROW EXECUTE FUNCTION sync_rental_units();
        CREATE TABLE rental_assignments (
            unit_id bigint REFERENCES rental_units(id), booking_id bigint REFERENCES rental_bookings(id),
            PRIMARY KEY(unit_id,booking_id)
        );
        CREATE TABLE rental_repairs (
            id bigserial PRIMARY KEY, unit_id bigint NOT NULL REFERENCES rental_units(id),
            notes text NOT NULL, cost bigint NOT NULL, compensation bigint NOT NULL,
            opened_at bigint NOT NULL, closed_at bigint
        );
        ALTER TABLE rental_handovers ADD COLUMN photo text;
        CREATE TABLE rental_rates (
            id bigserial PRIMARY KEY, product_id bigint NOT NULL REFERENCES rental_products(id),
            starts_on date NOT NULL, ends_on date NOT NULL CHECK(ends_on>=starts_on),
            weekend boolean NOT NULL, price bigint NOT NULL CHECK(price BETWEEN 1 AND 100000000)
        );
        CREATE FUNCTION rental_rate(item bigint, start_ms bigint) RETURNS bigint LANGUAGE sql STABLE AS $rate$
            SELECT coalesce((SELECT price FROM rental_rates, LATERAL
                (SELECT (to_timestamp(start_ms/1000.0) AT TIME ZONE 'Asia/Jakarta')::date AS day) d
                WHERE product_id=item AND day BETWEEN starts_on AND ends_on
                AND (NOT weekend OR extract(isodow FROM day)>=6) ORDER BY id DESC LIMIT 1),
                (SELECT price FROM rental_products WHERE id=item));
        $rate$;
        CREATE TABLE rental_bundles (
            id bigserial PRIMARY KEY, name varchar(80) NOT NULL, product_id bigint NOT NULL REFERENCES rental_products(id),
            extra_id bigint NOT NULL REFERENCES rental_products(id), percent integer NOT NULL CHECK(percent BETWEEN 1 AND 90),
            CHECK(product_id<>extra_id)
        );
        CREATE TABLE rental_delivery_zones (
            id bigserial PRIMARY KEY, branch_id bigint NOT NULL REFERENCES rental_branches(id),
            name varchar(80) NOT NULL, km integer NOT NULL CHECK(km>0), per_km integer NOT NULL CHECK(per_km>0)
        );
        ALTER TABLE rental_bookings ADD COLUMN extra_rate bigint NOT NULL DEFAULT 0,
            ADD COLUMN delivery_fee bigint NOT NULL DEFAULT 0, ADD COLUMN destination text,
            ADD COLUMN points integer NOT NULL DEFAULT 0, ADD COLUMN extension_periods integer NOT NULL DEFAULT 0;
        DO $constraint$
        DECLARE rule_name text;
        BEGIN
            SELECT conname INTO rule_name FROM pg_constraint WHERE conrelid='rental_bookings'::regclass AND contype='c'
                AND pg_get_constraintdef(oid) LIKE '%amount%' AND pg_get_constraintdef(oid) LIKE '%unit_price%';
            EXECUTE format('ALTER TABLE rental_bookings DROP CONSTRAINT %I',rule_name);
        END $constraint$;
        ALTER TABLE rental_bookings ADD CONSTRAINT rental_total CHECK (
            amount>0 AND amount=(unit_price*quantity+extra_rate)*(duration-extension_periods)+delivery_fee-discount
            AND extra_rate>=0 AND delivery_fee>=0 AND points>=0 AND extension_periods>=0 AND extension_periods<duration
        );
        CREATE TABLE rental_extras (
            booking_id bigint REFERENCES rental_bookings(id), product_id bigint REFERENCES rental_products(id),
            price bigint NOT NULL CHECK(price>0), PRIMARY KEY(booking_id,product_id)
        );
        CREATE INDEX rental_extras_product ON rental_extras(product_id,booking_id);
        CREATE VIEW rental_lines AS
            SELECT id AS booking_id, product_id, quantity, unit_price AS price FROM rental_bookings
            UNION ALL SELECT booking_id,product_id,1,price FROM rental_extras;
        CREATE FUNCTION rental_peak_except(item bigint, begin_ms bigint, end_ms bigint, clock_ms bigint, excluded bigint)
        RETURNS bigint LANGUAGE sql STABLE AS $peak$
            WITH overlap AS (
                SELECT greatest(b.starts_at,begin_ms) AS a, least(b.ends_at,end_ms) AS z, l.quantity AS qty
                FROM rental_lines l JOIN rental_bookings b ON b.id=l.booking_id
                WHERE l.product_id=item AND b.id<>excluded AND b.starts_at<end_ms AND b.ends_at>begin_ms
                AND (b.status IN ('confirmed','checked_in','in_use') OR (b.status='pending' AND b.payment_due_at>clock_ms))
            ), moves AS (
                SELECT a AS t,qty AS n FROM overlap UNION ALL SELECT z,-qty FROM overlap
            ), occupancy AS (SELECT sum(sum(n)) OVER(ORDER BY t) AS n FROM moves GROUP BY t)
            SELECT coalesce(max(n),0)::bigint + (SELECT count(*) FROM rental_units WHERE product_id=item AND serviced AND NOT retired)
            FROM occupancy;
        $peak$;
        CREATE OR REPLACE FUNCTION rental_reserved_peak(item_id bigint, slot_start bigint, slot_end bigint, checked_at bigint)
        RETURNS bigint LANGUAGE sql STABLE AS $peak$
            SELECT rental_peak_except(item_id,slot_start,slot_end,checked_at,0);
        $peak$;
        CREATE FUNCTION rental_points(member bigint, clock_ms bigint) RETURNS bigint LANGUAGE sql STABLE AS $points$
            SELECT coalesce(sum(CASE WHEN status='completed' THEN (amount-delivery_fee)/10000 ELSE 0 END - points),0)::bigint
            FROM rental_bookings WHERE user_id=member AND status<>'cancelled' AND (status<>'pending' OR payment_due_at>clock_ms);
        $points$;
        CREATE TABLE rental_changes (
            id bigserial PRIMARY KEY, booking_id bigint NOT NULL REFERENCES rental_bookings(id),
            kind text NOT NULL CHECK(kind IN ('extend','move','refund')), starts_at bigint NOT NULL, ends_at bigint NOT NULL,
            periods integer NOT NULL, amount bigint NOT NULL, reason text NOT NULL, status text NOT NULL DEFAULT 'pending',
            decided_by bigint REFERENCES users(id), decided_at bigint, reference text
        );
        CREATE UNIQUE INDEX rental_one_change ON rental_changes(booking_id) WHERE status='pending';
        ALTER VIEW rental_finance_ledger RENAME TO rental_base_ledger;
        CREATE VIEW rental_finance_ledger AS
            SELECT * FROM rental_base_ledger UNION ALL
            SELECT CASE WHEN rc.kind='refund' THEN 'expense' ELSE 'payment' END, b.id, p.branch_id, br.name,
                (to_timestamp(rc.decided_at/1000.0) AT TIME ZONE 'Asia/Jakarta')::date,rc.decided_at,
                (CASE WHEN rc.kind='refund' THEN 'Refund ' ELSE 'Perpanjangan ' END)||p.name,
                customer.name, CASE WHEN rc.kind='refund' THEN 'refund' ELSE 'cash' END,rc.reference,
                CASE WHEN rc.kind='refund' THEN 0 ELSE rc.amount END,0,rc.amount,operator.name,NULL,NULL,
                CASE WHEN rc.kind='refund' THEN NULL ELSE 'extension' END
            FROM rental_changes rc JOIN rental_bookings b ON b.id=rc.booking_id
            JOIN rental_products p ON p.id=b.product_id JOIN rental_branches br ON br.id=p.branch_id
            JOIN users customer ON customer.id=b.user_id JOIN users operator ON operator.id=rc.decided_by
            WHERE rc.status='approved' AND rc.kind IN ('extend','refund');
        CREATE TABLE rental_waitlist (
            id bigserial PRIMARY KEY, user_id bigint NOT NULL REFERENCES users(id),
            product_id bigint NOT NULL REFERENCES rental_products(id), starts_at bigint NOT NULL,
            ends_at bigint NOT NULL, quantity integer NOT NULL, notified_at bigint,
            UNIQUE(user_id,product_id,starts_at,ends_at,quantity)
        );
        CREATE TABLE rental_notices (
            key text PRIMARY KEY, user_id bigint NOT NULL REFERENCES users(id), body text NOT NULL,
            created_ms bigint NOT NULL, sent_ms bigint, attempts integer NOT NULL DEFAULT 0, retry_ms bigint NOT NULL DEFAULT 0
        );
        ")
        .unprepared()
        .await?;
    Ok(())
}
