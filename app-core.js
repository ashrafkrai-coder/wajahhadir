export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

export function csvCell(value) {
  let text = String(value);
  if (/^[=+@-]/.test(text)) text = "'" + text;
  return `"${text.replace(/"/g, '""')}"`;
}

export function uniqueNames(text, existing = []) {
  const seen = new Set(existing.map((name) => String(name).trim().toLocaleLowerCase()));
  const result = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const name = raw.replace(/^\s*\d+[.)\-\s]+/, '').trim();
    const key = name.toLocaleLowerCase();
    if (name && !seen.has(key)) {
      seen.add(key);
      result.push(name);
    }
  }
  return result;
}

export function isValidBackup(data) {
  return Boolean(data && data.app === 'Hadir Wajah' && Array.isArray(data.students) && data.attendance && typeof data.attendance === 'object' && !Array.isArray(data.attendance));
}

export function normalizeSessions(value) {
  const sessions = Array.isArray(value) ? value : [];
  return Array.from({ length: 12 }, (_, index) => {
    const item = sessions[index];
    const date = typeof item === 'string' ? item : item && (item.tarikh || item.date);
    const validDate = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
      && !Number.isNaN(Date.parse(`${date}T00:00:00Z`))
      && new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date;
    return { sesi: index + 1, tarikh: validDate ? date : '' };
  });
}
