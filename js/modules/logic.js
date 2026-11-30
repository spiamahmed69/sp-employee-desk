/* SP Employee Desk — pure logic (no DOM). UMD: usable in the browser and in Node tests. */
(function (root) {
  'use strict';

  function parseDate(s) { // 'YYYY-MM-DD' -> Date at local midnight, or null
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
    var p = s.split('-').map(Number);
    var d = new Date(p[0], p[1] - 1, p[2]);
    if (d.getFullYear() !== p[0] || d.getMonth() !== p[1] - 1 || d.getDate() !== p[2]) return null;
    return d;
  }

  function fmtDate(d) {
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return d.getFullYear() + '-' + m + '-' + day;
  }

  function todayStr() { return fmtDate(new Date()); }

  function monthStr(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  }

  // Inclusive calendar days from `from` to `to`. Returns 0 when invalid / reversed.
  function leaveDays(from, to) {
    var a = parseDate(from), b = parseDate(to);
    if (!a || !b || b < a) return 0;
    return Math.round((b - a) / 86400000) + 1;
  }

  function overlaps(aFrom, aTo, bFrom, bTo) {
    var a1 = parseDate(aFrom), a2 = parseDate(aTo), b1 = parseDate(bFrom), b2 = parseDate(bTo);
    if (!a1 || !a2 || !b1 || !b2) return false;
    return a1 <= b2 && b1 <= a2;
  }

  // Attendance % for one employee in a month.
  // records: array of statuses ('present'|'absent'|'leave'|'half') recorded that month.
  // Formula: (present + 0.5 * half) / recorded days * 100. No records -> null.
  function attendancePct(records) {
    var n = records.length;
    if (!n) return null;
    var score = 0;
    records.forEach(function (s) {
      if (s === 'present') score += 1;
      else if (s === 'half') score += 0.5;
    });
    return Math.round((score / n) * 1000) / 10;
  }

  function attendanceCounts(records) {
    var c = { present: 0, absent: 0, leave: 0, half: 0 };
    records.forEach(function (s) { if (c[s] !== undefined) c[s]++; });
    return c;
  }

  // Annual leave balance: allowance - approved Annual leave days taken in `year`.
  function leaveBalance(allowance, leaves, year) {
    var taken = 0, sick = 0, casual = 0, unpaid = 0;
    leaves.forEach(function (l) {
      if (l.status !== 'approved') return;
      var d = leaveDays(l.from, l.to);
      var y = parseDate(l.from);
      if (!y || y.getFullYear() !== year) return;
      if (l.type === 'Annual') taken += d;
      else if (l.type === 'Sick') sick += d;
      else if (l.type === 'Casual') casual += d;
      else if (l.type === 'Unpaid') unpaid += d;
    });
    return { allowance: allowance, taken: taken, balance: allowance - taken, sick: sick, casual: casual, unpaid: unpaid };
  }

  function netPay(basic, bonus, deduction) {
    return (Number(basic) || 0) + (Number(bonus) || 0) - (Number(deduction) || 0);
  }

  function salaryTotal(employees) {
    return employees.reduce(function (sum, e) { return sum + (Number(e.salary) || 0); }, 0);
  }

  function formatTaka(n) {
    return '৳' + (Number(n) || 0).toLocaleString('en-IN');
  }

  function csvEscape(v) {
    var s = String(v === undefined || v === null ? '' : v);
    if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function employeesCsv(employees) {
    var header = ['Name', 'Employee ID', 'Department', 'Designation', 'Phone', 'Email', 'Join date', 'Monthly salary (BDT)'];
    var lines = [header.map(csvEscape).join(',')];
    employees.forEach(function (e) {
      lines.push([e.name, e.code, e.department, e.designation, e.phone || '', e.email || '', e.joinDate, e.salary].map(csvEscape).join(','));
    });
    return lines.join('\r\n');
  }

  function attendanceCsv(employees, attendance, month) {
    // One row per employee: counts + % for the given month (YYYY-MM).
    var lines = [['Employee', 'Employee ID', 'Present', 'Absent', 'Leave', 'Half Day', 'Days recorded', 'Attendance %'].map(csvEscape).join(',')];
    employees.forEach(function (e) {
      var recs = [];
      Object.keys(attendance).forEach(function (date) {
        if (date.slice(0, 7) === month && attendance[date] && attendance[date][e.id]) recs.push(attendance[date][e.id]);
      });
      var c = attendanceCounts(recs);
      var pct = attendancePct(recs);
      lines.push([e.name, e.code, c.present, c.absent, c.leave, c.half, recs.length, pct === null ? '' : pct].map(csvEscape).join(','));
    });
    return lines.join('\r\n');
  }

  function validateEmployee(e, existing, editingId) {
    if (!e.name || !String(e.name).trim()) return 'Please enter the employee name.';
    if (!e.code || !String(e.code).trim()) return 'Please enter an employee ID.';
    if (existing.some(function (x) { return x.id !== editingId && x.code.toLowerCase() === String(e.code).trim().toLowerCase(); }))
      return 'Employee ID "' + e.code.trim() + '" is already used. Employee IDs must be unique.';
    if (!e.department) return 'Please choose a department.';
    if (!e.designation || !String(e.designation).trim()) return 'Please enter the designation.';
    if (!parseDate(e.joinDate)) return 'Please choose a valid join date.';
    if (e.salary === '' || e.salary === null || isNaN(Number(e.salary)) || Number(e.salary) < 0)
      return 'Please enter a monthly salary of 0 or more.';
    if (e.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.email)) return 'That email address does not look valid.';
    return null;
  }

  function validateLeave(l, existingLeaves) {
    if (!l.employeeId) return 'Please choose an employee.';
    if (!parseDate(l.from) || !parseDate(l.to)) return 'Please choose valid from and to dates.';
    if (parseDate(l.to) < parseDate(l.from)) return 'The end date cannot be before the start date.';
    var clash = existingLeaves.some(function (x) {
      return x.employeeId === l.employeeId && x.status !== 'rejected' && overlaps(l.from, l.to, x.from, x.to);
    });
    if (clash) return 'These dates overlap an existing leave request for this employee.';
    return null;
  }

  function validateImport(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return 'Import file must contain one data object.';
    if (!Array.isArray(data.employees)) return 'Import file is missing the employees list.';
    for (var i = 0; i < data.employees.length; i++) {
      var e = data.employees[i];
      if (!e || typeof e !== 'object' || !e.name || !e.code || !e.department || !e.designation || !parseDate(e.joinDate) || isNaN(Number(e.salary)))
        return 'Employee #' + (i + 1) + ' in the import file is incomplete.';
    }
    if (data.leaves && !Array.isArray(data.leaves)) return 'Import file has a bad leaves list.';
    if (data.attendance && (typeof data.attendance !== 'object' || Array.isArray(data.attendance))) return 'Import file has bad attendance data.';
    return null;
  }

  function sortEmployees(list, key) {
    var arr = list.slice();
    if (key === 'join') arr.sort(function (a, b) { return String(a.joinDate).localeCompare(String(b.joinDate)); });
    else if (key === 'salary-desc') arr.sort(function (a, b) { return Number(b.salary) - Number(a.salary); });
    else if (key === 'salary-asc') arr.sort(function (a, b) { return Number(a.salary) - Number(b.salary); });
    else arr.sort(function (a, b) { return String(a.name).toLowerCase().localeCompare(String(b.name).toLowerCase()); });
    return arr;
  }

  var api = {
    parseDate: parseDate, fmtDate: fmtDate, todayStr: todayStr, monthStr: monthStr,
    leaveDays: leaveDays, overlaps: overlaps, attendancePct: attendancePct,
    attendanceCounts: attendanceCounts, leaveBalance: leaveBalance, netPay: netPay,
    salaryTotal: salaryTotal, formatTaka: formatTaka, csvEscape: csvEscape,
    employeesCsv: employeesCsv, attendanceCsv: attendanceCsv,
    validateEmployee: validateEmployee, validateLeave: validateLeave,
    validateImport: validateImport, sortEmployees: sortEmployees
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.SPDeskLogic = api;
})(typeof window !== 'undefined' ? window : globalThis);
