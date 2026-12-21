use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
        ALTER TABLE users ADD COLUMN role varchar(20) NOT NULL DEFAULT 'customer'
            CHECK (role IN ('customer', 'staff', 'admin', 'super_admin'));

        CREATE TABLE rental_branches (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            name varchar(100) NOT NULL UNIQUE,
            city varchar(70) NOT NULL
        );

        CREATE TABLE rental_categories (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            name varchar(70) NOT NULL UNIQUE
        );

        CREATE TABLE rental_products (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            slug varchar(40) NOT NULL UNIQUE,
            branch_id bigint NOT NULL REFERENCES rental_branches(id),
            category_id bigint NOT NULL REFERENCES rental_categories(id),
            name varchar(120) NOT NULL,
            description text NOT NULL,
            location varchar(100) NOT NULL,
            unit varchar(4) NOT NULL CHECK (unit IN ('hari', 'jam')),
            price bigint NOT NULL CHECK (price BETWEEN 1 AND 100000000),
            stock integer NOT NULL CHECK (stock BETWEEN 0 AND 999),
            maintenance boolean NOT NULL DEFAULT false
        );

        CREATE TABLE rental_vouchers (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            code varchar(20) NOT NULL UNIQUE CHECK (code = upper(code)),
            discount_percent integer NOT NULL CHECK (discount_percent BETWEEN 1 AND 99),
            active boolean NOT NULL DEFAULT true
        );

        CREATE TABLE rental_bookings (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            request_id varchar(36) NOT NULL,
            user_id bigint NOT NULL REFERENCES users(id),
            product_id bigint NOT NULL REFERENCES rental_products(id),
            voucher_id bigint REFERENCES rental_vouchers(id),
            starts_at bigint NOT NULL,
            ends_at bigint NOT NULL CHECK (ends_at > starts_at),
            duration integer NOT NULL CHECK (duration BETWEEN 1 AND 30),
            quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 999),
            unit_price bigint NOT NULL CHECK (unit_price > 0),
            discount bigint NOT NULL DEFAULT 0 CHECK (discount >= 0),
            amount bigint NOT NULL CHECK (amount > 0 AND amount = unit_price * quantity * duration - discount),
            payment_due_at bigint NOT NULL,
            status varchar(16) NOT NULL DEFAULT 'pending' CHECK (
                status IN ('pending', 'confirmed', 'checked_in', 'in_use', 'checked_out', 'completed', 'cancelled')
            ),
            created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
            UNIQUE (user_id, request_id)
        );

        CREATE INDEX rental_bookings_product_period ON rental_bookings (product_id, starts_at, ends_at);
        CREATE INDEX rental_bookings_user_history ON rental_bookings (user_id, id DESC);

        CREATE TABLE rental_payments (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            booking_id bigint NOT NULL UNIQUE REFERENCES rental_bookings(id),
            method varchar(25) NOT NULL CHECK (method IN ('transfer_bank', 'qris', 'virtual_account')),
            reference varchar(120) NOT NULL,
            submitted_at bigint NOT NULL,
            verified_at bigint,
            verified_by bigint REFERENCES users(id),
            CHECK ((verified_at IS NULL) = (verified_by IS NULL))
        );

        CREATE UNIQUE INDEX rental_verified_payment_reference
            ON rental_payments (method, lower(reference)) WHERE verified_at IS NOT NULL;

        CREATE TABLE rental_handovers (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            booking_id bigint NOT NULL REFERENCES rental_bookings(id),
            staff_id bigint NOT NULL REFERENCES users(id),
            kind varchar(10) NOT NULL CHECK (kind IN ('pickup', 'return')),
            notes text NOT NULL,
            recorded_at bigint NOT NULL,
            UNIQUE (booking_id, kind)
        );

        CREATE TABLE rental_reviews (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            booking_id bigint NOT NULL UNIQUE REFERENCES rental_bookings(id),
            rating integer NOT NULL CHECK (rating BETWEEN 1 AND 5),
            comment varchar(500) NOT NULL,
            created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE rental_activity (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            actor_id bigint REFERENCES users(id) ON DELETE SET NULL,
            booking_id bigint REFERENCES rental_bookings(id),
            label text NOT NULL,
            recorded_at bigint NOT NULL
        );

        INSERT INTO rental_branches (name, city) VALUES ('Cabang Bandung', 'Bandung'), ('Cabang Jakarta', 'Jakarta');
        INSERT INTO rental_categories (name) VALUES ('Kamera'), ('Kendaraan'), ('Ruangan'), ('Outdoor');
        INSERT INTO rental_vouchers (code, discount_percent) VALUES ('SEWA10', 10);
        INSERT INTO rental_products (slug, branch_id, category_id, name, description, location, unit, price, stock)
        SELECT item.slug, branch.id, category.id, item.name, item.description, item.location, item.unit, item.price, item.stock
        FROM (VALUES
            ('kamera', 'Bandung', 'Kamera', 'Sony Alpha A7 III', 'Kamera mirrorless full-frame dengan lensa 28–70 mm, baterai, dan tas.', 'Bandung Wetan', 'hari', 250000, 3),
            ('motor', 'Bandung', 'Kendaraan', 'Yamaha NMAX 155', 'Skuter otomatis 155 cc dengan dua helm dan jas hujan. Bawa SIM C saat pengambilan.', 'Coblong', 'hari', 150000, 4),
            ('ruang', 'Jakarta', 'Ruangan', 'Ruang Meeting The Loft', 'Ruang rapat privat untuk delapan orang dengan Wi-Fi, layar presentasi, dan papan tulis.', 'Jakarta Selatan', 'jam', 175000, 1),
            ('tenda', 'Bandung', 'Outdoor', 'Tenda Camping 4 Orang', 'Tenda berlapis ganda untuk empat orang dengan pasak, tali, dan tas.', 'Lembang', 'hari', 85000, 5)
        ) AS item(slug, city, category, name, description, location, unit, price, stock)
        JOIN rental_branches branch ON branch.city = item.city
        JOIN rental_categories category ON category.name = item.category;
        "
    )
    .unprepared()
    .await?;
    Ok(())
}
