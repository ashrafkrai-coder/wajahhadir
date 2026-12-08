export const TRUSTED_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbyVrq1wK7V2npFU1zhYK6J4oXzzGiN9ZWHi36DZwBQLee4tUXGb8kE9CZpqjZB3mSN74w/exec';

/**
 * Mengescaped aksara HTML untuk mencegah serangan Cross-Site Scripting (XSS).
 * @param {any} value - Nilai yang ingin diescaped.
 * @returns {string} String yang telah diescaped dengan selamat.
 */
export function escapeHtml(value) {
  // Penambahbaikan 1: Kendalikan null/undefined secara eksplisit supaya tidak menjadi string "null" atau "undefined"
  if (value == null) return '';
  
  return String(value).replace(/[&<>"']/g, (char) => {
    return {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[char];
  });
}

/**
 * Memformat nilai untuk sel CSV dengan selamat, mencegah serangan Formula Injection (CVE).
 * @param {any} value - Nilai yang ingin diformat.
 * @returns {string} String yang diformat untuk CSV.
 */
export function csvCell(value) {
  let text = String(value ?? ''); // Penambahbaikan 2: Nullish coalescing untuk keselamatan
  
  // Mencegah Formula Injection: Jika bermula dengan =, +, @, atau -, awali dengan petikan tunggal
  // Ini menghalang pelaksanaan formula berbahaya (cth: =cmd|' /C calc'!A0) dalam Excel/Sheets
  if (/^[=+@-]/.test(text)) {
    text = "'" + text;
  }
  
  // Escape petikan berganda dan bungkus keseluruhan nilai dalam petikan berganda
  return `"${text.replace(/"/g, '""')}"`;
}

/**
 * Mengekstrak dan menapis nama unik daripada senarai berbilang baris, 
 * mengabaikan nombor senarai (cth: "1. Ali" -> "Ali") dan nama yang sudah wujud.
 * @param {string} text - Teks input berbilang baris.
 * @param {string[]} existing - Senarai nama yang sudah wujud untuk dielakkan.
 * @returns {string[]} Senarai nama unik yang telah dibersihkan.
 */
export function uniqueNames(text, existing = []) {
  // Penambahbaikan 3: Gunakan 'ms' locale untuk perbandingan kes yang lebih tepat dengan nama Melayu
  const seen = new Set(existing.map((name) => String(name).trim().toLocaleLowerCase('ms')));
  const result = [];
  
  for (const raw of String(text).split(/\r?\n/)) {
    // Buang nombor senarai di awal (cth: "1.", "2)", "3 -") dan ruang kosong
    const name = raw.replace(/^\s*\d+[.)\-\s]+/, '').trim();
    const key = name.toLocaleLowerCase('ms');
    
    if (name && !seen.has(key)) {
      seen.add(key);
      result.push(name);
    }
  }
  
  return result;
}

export function faceScanStatus({ review = [], pending = [], alreadyPresent = [], ignored = [], detectedCount = 0 } = {}) {
  const names = (values) => [...new Set(values.filter(Boolean))].join(', ');
  if (review.length) return `Padanan untuk disemak: ${names(review)}`;
  if (pending.length) return `Mengesahkan padanan: ${names(pending)}`;
  if (alreadyPresent.length) return `Padanan dikenal pasti, sudah ditandakan hadir: ${names(alreadyPresent)}`;
  if (ignored.length) return `Padanan dikenal pasti tetapi diabaikan: ${names(ignored)}`;
  if (detectedCount > 0) {
    return `${detectedCount} wajah dikesan tetapi tiada padanan yakin. Pastikan templat didaftarkan dan wajah jelas dengan pencahayaan cukup.`;
  }
  return 'Mencari wajah…';
}

/**
 * Mengesahkan struktur data sandaran (backup) sebelum pemulihan.
 * @param {any} data - Objek data yang ingin disahkan.
 * @returns {boolean} True jika struktur data sah, false jika sebaliknya.
 */
export function isValidBackup(data) {
  return Boolean(
    data && 
    data.app === 'Hadir Wajah' && 
    Array.isArray(data.students) && 
    data.attendance && 
    typeof data.attendance === 'object' && 
    !Array.isArray(data.attendance)
  );
}

/**
 * Menormalisasi data sesi kepada format piawai 12 sesi dengan pengesahan tarikh yang ketat.
 * @param {any} value - Data sesi input (boleh jadi array objek atau array string).
 * @returns {Array<{sesi: number, tarikh: string}>} Array 12 objek sesi yang dinormalisasi.
 */
export function normalizeSessions(value) {
  const sessions = Array.isArray(value) ? value : [];
  
  return Array.from({ length: 12 }, (_, index) => {
    const item = sessions[index];
    // Sokong kedua-dua format: string terus atau objek dengan 'tarikh'/'date'
    const date = typeof item === 'string' ? item : (item && (item.tarikh || item.date));
    
    // Penambahbaikan 4: Pengesahan tarikh yang lebih ringkas tetapi ketat
    // Memastikan format YYYY-MM-DD dan tarikh tersebut benar-benar wujud (cth: menolak 2023-02-29)
    let validDate = '';
    if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      const d = new Date(`${date}T00:00:00Z`);
      // Semak jika tarikh adalah sah dan tidak berubah selepas diproses (mencegah anjakan zon masa)
      if (!Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === date) {
        validDate = date;
      }
    }
    
    return { 
      sesi: index + 1, 
      tarikh: validDate 
    };
  });
}