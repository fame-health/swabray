use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
        ALTER TABLE rental_products
            ADD COLUMN active boolean NOT NULL DEFAULT true,
            ADD COLUMN image_key varchar(40);

        UPDATE rental_products SET image_key = slug
        WHERE slug IN ('kamera', 'motor', 'ruang', 'tenda');

        INSERT INTO rental_categories (name) VALUES ('Olahraga'), ('Elektronik')
        ON CONFLICT (name) DO NOTHING;

        INSERT INTO rental_products (
            slug, branch_id, category_id, name, description, location, unit, price, stock, maintenance, image_key
        )
        SELECT item.slug, branch.id, category.id, item.name, item.description, item.location,
               item.unit, item.price, item.stock, item.maintenance, item.image_key
        FROM (VALUES
            ('ruang-bandung', 'Cabang Bandung', 'Ruangan', 'Ruang Rapat Dago 6 Orang', 'Ruang rapat privat untuk enam orang dengan layar presentasi.', 'Dago', 'jam', 150000, 2, false, 'ruang'),
            ('badminton-bandung', 'Cabang Bandung', 'Olahraga', 'Lapangan Badminton Indoor', 'Sewa satu lapangan indoor dengan jaring dan pencahayaan.', 'Antapani', 'jam', 65000, 3, false, 'badminton'),
            ('proyektor-bandung', 'Cabang Bandung', 'Elektronik', 'Proyektor Presentasi', 'Proyektor untuk rapat dan kelas dengan kabel HDMI serta tas.', 'Bandung Wetan', 'hari', 125000, 2, true, 'proyektor'),
            ('kamera-jakarta', 'Cabang Jakarta', 'Kamera', 'Sony Alpha A7 III', 'Kamera mirrorless full-frame dengan lensa 28–70 mm dan satu baterai.', 'Tebet', 'hari', 275000, 1, false, 'kamera'),
            ('motor-jakarta', 'Cabang Jakarta', 'Kendaraan', 'Yamaha NMAX 155', 'Skuter otomatis dengan dua helm. Bawa SIM C saat pengambilan.', 'Kemang', 'hari', 170000, 4, false, 'motor'),
            ('tenda-jakarta', 'Cabang Jakarta', 'Outdoor', 'Tenda Camping 4 Orang', 'Tenda berlapis ganda dilengkapi pasak, tali, dan tas penyimpanan.', 'Cilandak', 'hari', 95000, 0, false, 'tenda'),
            ('badminton-jakarta', 'Cabang Jakarta', 'Olahraga', 'Lapangan Badminton Indoor', 'Sewa satu lapangan indoor untuk latihan atau permainan bersama.', 'Pancoran', 'jam', 90000, 4, false, 'badminton'),
            ('proyektor-jakarta', 'Cabang Jakarta', 'Elektronik', 'Paket Proyektor dan Layar', 'Proyektor portabel, layar lipat, kabel HDMI, dan remote untuk acara kecil.', 'Pondok Indah', 'hari', 150000, 3, false, 'proyektor')
        ) AS item(slug, branch, category, name, description, location, unit, price, stock, maintenance, image_key)
        JOIN rental_branches branch ON branch.name = item.branch
        JOIN rental_categories category ON category.name = item.category
        ON CONFLICT (slug) DO NOTHING;

        CREATE FUNCTION rental_reserved_peak(item_id bigint, slot_start bigint, slot_end bigint, checked_at bigint)
        RETURNS bigint
        LANGUAGE sql STABLE
        AS $peak$
            WITH overlapping AS (
                SELECT GREATEST(starts_at, slot_start) AS starts,
                       LEAST(ends_at, slot_end) AS ends, quantity
                FROM rental_bookings
                WHERE product_id = item_id
                  AND starts_at < slot_end AND ends_at > slot_start
                  AND (status IN ('confirmed', 'checked_in', 'in_use')
                       OR (status = 'pending' AND payment_due_at > checked_at))
            ), movement AS (
                SELECT starts AS point, quantity AS delta FROM overlapping
                UNION ALL
                SELECT ends AS point, -quantity AS delta FROM overlapping
            ), occupancy AS (
                SELECT sum(sum(delta)) OVER (ORDER BY point) AS units
                FROM movement GROUP BY point
            )
            SELECT COALESCE(max(units), 0)::bigint FROM occupancy;
        $peak$;
        "
    )
    .unprepared()
    .await?;
    Ok(())
}

