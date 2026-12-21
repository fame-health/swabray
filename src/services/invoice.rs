use laravel::{db, time::Timestamp};
use pdf_writer::{Content, Finish, Name, Pdf, Rect, Ref, Str};

#[derive(db::FromRow)]
pub(crate) struct Invoice {
    id: u64,
    customer: String,
    product: String,
    branch: String,
    city: String,
    starts_at: i64,
    ends_at: i64,
    quantity: i32,
    duration: i32,
    unit: String,
    unit_price: i64,
    extra_rate: i64,
    delivery_fee: i64,
    extension: i64,
    discount: i64,
    amount: i64,
    late_fee_amount: i64,
    late_fee_paid_at: Option<i64>,
    payment_option: String,
    online_amount: Option<i64>,
    verified_at: Option<i64>,
    cash_amount: Option<i64>,
    received_at: Option<i64>,
}

const REGULAR: Name<'static> = Name(b"Regular");
const BOLD: Name<'static> = Name(b"Bold");
const INK: [f32; 3] = [0.10, 0.15, 0.11];
const MUTED: [f32; 3] = [0.30, 0.37, 0.32];
const PALE: [f32; 3] = [0.94, 0.97, 0.93];
const LINE: [f32; 3] = [0.85, 0.89, 0.85];
const WHITE: [f32; 3] = [1.0, 1.0, 1.0];
const ACCENT: [f32; 3] = [0.82, 0.97, 0.39];
const A5_WIDTH: f32 = 419.53;
const A5_HEIGHT: f32 = 595.28;
const LEFT: f32 = 24.0;
const RIGHT: f32 = A5_WIDTH - LEFT;
const BODY_WIDTH: f32 = RIGHT - LEFT;
const AMOUNT_RIGHT: f32 = RIGHT - 9.0;

pub(crate) fn render(invoice: &Invoice) -> laravel::Result<Vec<u8>> {
    let catalog = Ref::new(1);
    let pages = Ref::new(2);
    let page = Ref::new(3);
    let contents = Ref::new(4);
    let regular_font = Ref::new(5);
    let bold_font = Ref::new(6);
    let mut pdf = Pdf::new();
    pdf.catalog(catalog).pages(pages);
    pdf.pages(pages).kids([page]).count(1);
    let mut writer = pdf.page(page);
    writer
        .parent(pages)
        .media_box(Rect::new(0.0, 0.0, A5_WIDTH, A5_HEIGHT))
        .contents(contents);
    writer
        .resources()
        .fonts()
        .pair(REGULAR, regular_font)
        .pair(BOLD, bold_font);
    writer.finish();
    pdf.type1_font(regular_font)
        .base_font(Name(b"Helvetica"))
        .encoding_predefined(Name(b"WinAnsiEncoding"));
    pdf.type1_font(bold_font)
        .base_font(Name(b"Helvetica-Bold"))
        .encoding_predefined(Name(b"WinAnsiEncoding"));

    let mut content = Content::new();
    block(&mut content, 0.0, 492.0, A5_WIDTH, A5_HEIGHT - 492.0, INK);
    line(&mut content, LEFT, 565.0, 12.0, BOLD, ACCENT, "SewaBray");
    line(&mut content, LEFT, 530.0, 27.0, BOLD, WHITE, "INVOICE");
    line(
        &mut content,
        LEFT,
        509.0,
        10.0,
        REGULAR,
        WHITE,
        &format!("Booking SB-{}", invoice.id),
    );
    block(&mut content, RIGHT - 64.0, 526.0, 64.0, 23.0, ACCENT);
    line(&mut content, RIGHT - 49.0, 534.0, 9.5, BOLD, INK, "LUNAS");

    let branch_x = 216.0;
    line(&mut content, LEFT, 474.0, 8.5, BOLD, MUTED, "PELANGGAN");
    line(&mut content, branch_x, 474.0, 8.5, BOLD, MUTED, "CABANG");
    wrap(&mut content, LEFT, 457.0, &invoice.customer, 176.0, 4);
    wrap(
        &mut content,
        branch_x,
        457.0,
        &format!("{}, {}", invoice.branch, invoice.city),
        RIGHT - branch_x,
        4,
    );

    block(&mut content, LEFT, 367.0, BODY_WIDTH, 39.0, PALE);
    line(&mut content, LEFT + 9.0, 392.0, 8.5, BOLD, MUTED, "MULAI SEWA");
    line(&mut content, branch_x, 392.0, 8.5, BOLD, MUTED, "SELESAI SEWA");
    line(
        &mut content,
        LEFT + 9.0,
        378.0,
        9.5,
        REGULAR,
        INK,
        &date(invoice.starts_at)?,
    );
    line(
        &mut content,
        branch_x,
        378.0,
        9.5,
        REGULAR,
        INK,
        &date(invoice.ends_at)?,
    );

    let subtotal = invoice.amount + invoice.discount - invoice.delivery_fee + invoice.extension;
    block(&mut content, LEFT, 335.0, BODY_WIDTH, 21.0, INK);
    for (x, label) in [
        (LEFT + 9.0, "BARANG / RUANG"),
        (156.0, "UNIT"),
        (188.0, "DURASI"),
        (250.0, "TARIF"),
        (335.0, "SUBTOTAL"),
    ] {
        line(&mut content, x, 342.0, 8.0, BOLD, WHITE, label);
    }
    let product_bottom = wrap(&mut content, LEFT + 9.0, 318.0, &invoice.product, 112.0, 6);
    line(
        &mut content,
        156.0,
        318.0,
        9.0,
        REGULAR,
        INK,
        &invoice.quantity.to_string(),
    );
    line(
        &mut content,
        188.0,
        318.0,
        9.0,
        REGULAR,
        INK,
        &format!("{} {}", invoice.duration, invoice.unit),
    );
    money(
        &mut content,
        298.0,
        318.0,
        invoice.unit_price + invoice.extra_rate,
        REGULAR,
        9.0,
    );
    money(&mut content, AMOUNT_RIGHT, 318.0, subtotal, REGULAR, 9.0);

    let table_end = product_bottom - 12.0;
    let summary_x = 205.0;
    let mut summary_y = table_end - 16.0;
    block(&mut content, LEFT, table_end, BODY_WIDTH, 1.0, LINE);
    if invoice.delivery_fee > 0 {
        line(&mut content, summary_x, summary_y, 9.0, REGULAR, MUTED, "Antar jemput");
        money(
            &mut content,
            AMOUNT_RIGHT,
            summary_y,
            invoice.delivery_fee,
            REGULAR,
            9.0,
        );
        summary_y -= 15.0;
    }
    if invoice.discount > 0 {
        line(&mut content, summary_x, summary_y, 9.0, REGULAR, MUTED, "Diskon / poin");
        money(&mut content, AMOUNT_RIGHT, summary_y, -invoice.discount, REGULAR, 9.0);
        summary_y -= 15.0;
    }
    if invoice.late_fee_amount > 0 {
        line(
            &mut content,
            summary_x,
            summary_y,
            9.0,
            REGULAR,
            MUTED,
            "Denda keterlambatan",
        );
        money(
            &mut content,
            AMOUNT_RIGHT,
            summary_y,
            invoice.late_fee_amount,
            REGULAR,
            9.0,
        );
        summary_y -= 15.0;
    }
    let total_y = summary_y - 9.0;
    block(
        &mut content,
        summary_x - 9.0,
        total_y - 8.0,
        RIGHT - summary_x + 9.0,
        25.0,
        PALE,
    );
    line(&mut content, summary_x, total_y, 9.0, BOLD, INK, "TOTAL TAGIHAN");
    money(
        &mut content,
        AMOUNT_RIGHT,
        total_y,
        invoice.amount + invoice.late_fee_amount + invoice.extension,
        BOLD,
        11.0,
    );

    line(
        &mut content,
        LEFT,
        total_y - 27.0,
        10.5,
        BOLD,
        INK,
        "Pembayaran diterima",
    );
    let mut y = total_y - 45.0;
    if let Some(amount) = invoice.online_amount {
        let label = match (invoice.payment_option.as_str(), amount < invoice.amount) {
            ("qris", true) => "DP QRIS",
            ("qris", false) => "QRIS lunas",
            _ => "Pembayaran terverifikasi",
        };
        payment(&mut content, y, label, invoice.verified_at, amount)?;
        y -= 16.0;
    }
    if let Some(amount) = invoice.cash_amount {
        payment(&mut content, y, "Tunai di cabang", invoice.received_at, amount)?;
        y -= 16.0;
    }
    if invoice.extension > 0 {
        payment(&mut content, y, "Tunai perpanjangan", None, invoice.extension)?;
        y -= 16.0;
    }
    if invoice.late_fee_amount > 0 {
        payment(
            &mut content,
            y,
            "Denda tunai di cabang",
            invoice.late_fee_paid_at,
            invoice.late_fee_amount,
        )?;
        y -= 16.0;
    }
    block(&mut content, LEFT, y + 4.0, BODY_WIDTH, 1.0, LINE);
    line(&mut content, LEFT, y - 12.0, 9.0, BOLD, INK, "Sisa tagihan");
    money(&mut content, AMOUNT_RIGHT, y - 12.0, 0, BOLD, 9.0);
    line(
        &mut content,
        LEFT,
        30.0,
        8.0,
        REGULAR,
        MUTED,
        "Simpan invoice ini sebagai bukti pembayaran.",
    );

    pdf.stream(contents, &content.finish());
    Ok(pdf.finish())
}

fn date(milliseconds: i64) -> laravel::Result<String> {
    Ok(Timestamp::from_millisecond(milliseconds)?
        .in_tz("Asia/Jakarta")?
        .strftime("%d/%m/%Y %H:%M WIB")
        .to_string())
}

fn payment(content: &mut Content, y: f32, label: &str, time: Option<i64>, amount: i64) -> laravel::Result<()> {
    line(content, LEFT, y, 9.5, REGULAR, INK, label);
    if let Some(time) = time {
        line(content, 174.0, y, 8.5, REGULAR, MUTED, &date(time)?);
    }
    money(content, AMOUNT_RIGHT, y, amount, REGULAR, 9.5);
    Ok(())
}

fn money(content: &mut Content, right: f32, y: f32, amount: i64, font: Name<'static>, size: f32) {
    let digits = amount.unsigned_abs().to_string();
    let mut text = if amount < 0 {
        String::from("-Rp ")
    } else {
        String::from("Rp ")
    };
    for (index, digit) in digits.chars().enumerate() {
        if index > 0 && (digits.len() - index).is_multiple_of(3) {
            text.push('.');
        }
        text.push(digit);
    }
    let width: f32 = text
        .bytes()
        .map(|byte| match byte {
            b'R' => 0.722,
            b'p' if font == BOLD => 0.611,
            b' ' | b'.' => 0.278,
            b'-' => 0.333,
            _ => 0.556,
        })
        .sum();
    line(content, right - size * width, y, size, font, INK, &text);
}

fn wrap(content: &mut Content, x: f32, y: f32, text: &str, width: f32, rows: usize) -> f32 {
    const SIZE: f32 = 9.5;
    let text: Vec<char> = text.split_whitespace().collect::<Vec<_>>().join(" ").chars().collect();
    let mut remaining = text.as_slice();
    let mut baseline = y;
    for row in 0..rows {
        let mut end = fitting_chars(remaining, width / SIZE);
        if row + 1 == rows && end < remaining.len() {
            end = fitting_chars(remaining, width / SIZE - 1.0);
        }
        if end < remaining.len() {
            end = remaining[..end]
                .iter()
                .rposition(|&ch| ch == ' ')
                .filter(|&at| at > 0)
                .unwrap_or(end);
        }
        let mut display: String = remaining[..end].iter().collect();
        if row + 1 == rows && end < remaining.len() {
            display.push('…');
        }
        baseline = y - row as f32 * 12.5;
        line(content, x, baseline, SIZE, REGULAR, INK, &display);
        remaining = &remaining[end..];
        if remaining.first() == Some(&' ') {
            remaining = &remaining[1..];
        }
        if remaining.is_empty() {
            break;
        }
    }
    baseline
}

fn fitting_chars(text: &[char], available: f32) -> usize {
    let mut used = 0.0;
    text.iter()
        .take_while(|&&character| {
            used += match character {
                ' ' | '.' | ',' | ':' | 'i' | 'j' | 'l' | 'I' | 't' | 'r' | 'f' => 0.40,
                'm' | 'w' | 'M' | 'W' | '@' | '%' => 1.02,
                'a'..='z' | '0'..='9' => 0.65,
                'A'..='Z' => 0.80,
                _ => 1.05,
            };
            used <= available
        })
        .count()
}

fn block(content: &mut Content, x: f32, y: f32, width: f32, height: f32, [r, g, b]: [f32; 3]) {
    content.set_fill_rgb(r, g, b).rect(x, y, width, height).fill_nonzero();
}

fn line(content: &mut Content, x: f32, y: f32, size: f32, font: Name<'static>, [r, g, b]: [f32; 3], text: &str) {
    let encoded: Vec<u8> = text
        .chars()
        .map(|character| match character {
            ' '..='~' | '\u{00A0}'..='\u{00FF}' => character as u8,
            '…' => 0x85,
            '‘' => 0x91,
            '’' => 0x92,
            '“' => 0x93,
            '”' => 0x94,
            '–' => 0x96,
            '—' => 0x97,
            _ => b'?',
        })
        .collect();
    content
        .set_fill_rgb(r, g, b)
        .begin_text()
        .set_font(font, size)
        .next_line(x, y)
        .show(Str(&encoded))
        .end_text();
}
