'use client';
import { money } from '@/lib/format';
import type { Report } from '@/lib/acc/reports';
import type { Sheet } from '@/lib/acc/io';
import { downloadCsvSheet, downloadXlsx, printPdf } from '@/lib/acc/download';

export function reportSheet(r: Report): Sheet {
  return {
    name: r.title,
    headers: r.columns.map((c) => c.label),
    rows: r.rows.map((row) => r.columns.map((c) => row.cells[c.key] ?? null)),
  };
}

/** Informe listo para ver, imprimir (PDF) y exportar a Excel o CSV. */
export default function ReportView({ report, business }: { report: Report; business?: { name: string; nit: string } }) {
  const fileName = `${report.title} ${report.period}`;
  return (
    <>
      <div className="row no-print" style={{ margin: '12px 0' }}>
        <button type="button" className="shrink" onClick={() => downloadXlsx(fileName, [reportSheet(report)])}>Exportar a Excel</button>
        <button type="button" className="ghost shrink" onClick={() => downloadCsvSheet(fileName, reportSheet(report))}>CSV</button>
        <button type="button" className="ghost shrink" onClick={() => printPdf(fileName)}>Imprimir / PDF</button>
      </div>
      <section className="card acc-report">
        <header className="acc-report-head">
          {business?.name && <div><strong>{business.name}</strong>{business.nit && <span className="muted"> · NIT {business.nit}</span>}</div>}
          <h2 style={{ margin: '4px 0 0' }}>{report.title}</h2>
          <div className="muted small">{report.period} · Valores en pesos colombianos</div>
        </header>
        {report.notes.map((n) => <p key={n} className="alert small" style={{ marginTop: 10 }}>{n}</p>)}
        <div className="table-wrap" style={{ marginTop: 10 }}>
          <table className="acc-table">
            <thead>
              <tr>{report.columns.map((c) => <th key={c.key} className={c.money ? 'num' : ''}>{c.label}</th>)}</tr>
            </thead>
            <tbody>
              {report.rows.length === 0 && <tr><td colSpan={report.columns.length} className="muted">Sin movimientos en este periodo.</td></tr>}
              {report.rows.map((row, i) => (
                <tr key={i} className={`${row.strong ? 'strong' : ''} ${row.section ? 'section' : ''}`}>
                  {report.columns.map((c, j) => {
                    const v = row.cells[c.key];
                    const indent = j === 1 && row.level ? { paddingLeft: 8 + (row.level - 1) * 14 } : undefined;
                    return (
                      <td key={c.key} className={c.money ? 'num' : ''} style={indent}>
                        {c.money ? (v == null || v === '' ? '' : <span className={Number(v) < 0 ? 'neg' : ''}>{money(Number(v))}</span>) : v}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
