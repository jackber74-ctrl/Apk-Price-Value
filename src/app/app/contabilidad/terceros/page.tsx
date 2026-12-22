'use client';
import { useEffect, useState } from 'react';
import CrudTable from '@/components/CrudTable';
import { list } from '@/lib/client';
import { PERSON_TYPES } from '@/lib/acc/tax';

type Third = { id: number; doc_type: string; doc: string; name: string; kind: string; person_type: string; email: string; phone: string; address: string; city: string };
type Center = { id: number; code: string; name: string };
const opts = (a: string[]) => a.map((v) => ({ value: v, label: v }));

export default function Terceros() {
  const [thirds, setThirds] = useState<Third[]>([]);
  const [centers, setCenters] = useState<Center[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    list<Third>('acc_thirds').then(setThirds).catch((e) => setError(e.message));
    list<Center>('acc_cost_centers').then(setCenters).catch(() => {});
  }, []);
  return (
    <>
      <div className="page-head">
        <h1>Terceros</h1>
        <p className="muted">Clientes, proveedores, empleados y entidades. Es un solo directorio con el cotizador, la facturación y los proveedores de la calculadora: lo que agregues o corrijas aquí aparece allá, y al revés.</p>
      </div>
      {error && <div className="alert bad">{error}</div>}
      <CrudTable<Third>
        resource="acc_thirds"
        rows={thirds}
        setRows={(u) => setThirds(u)}
        blank={{ name: 'Nuevo tercero', kind: 'Cliente', doc_type: 'CC', person_type: 'natural_declarante' }}
        addLabel="+ Agregar tercero"
        csvName="terceros"
        cols={[
          { key: 'doc_type', label: 'Tipo doc.', type: 'select', options: opts(['CC', 'NIT', 'CE', 'PP', 'TI', 'PEP']) },
          { key: 'doc', label: 'Documento', width: 130 },
          { key: 'name', label: 'Nombre o razón social', width: 220 },
          { key: 'kind', label: 'Tipo', type: 'select', options: opts(['Cliente', 'Proveedor', 'Empleado', 'Otro']) },
          { key: 'person_type', label: 'Persona (retenciones)', type: 'select', options: Object.entries(PERSON_TYPES).map(([value, label]) => ({ value, label })) },
          { key: 'phone', label: 'Teléfono', width: 120 },
          { key: 'email', label: 'Correo', width: 180 },
          { key: 'address', label: 'Dirección', width: 180 },
          { key: 'city', label: 'Ciudad', width: 110 },
        ]}
      />
      <div className="page-head" style={{ marginTop: 28 }}>
        <h2>Centros de costo</h2>
        <p className="muted">Sirven para ver resultados por línea de negocio, punto de venta o proyecto (por ejemplo «Moranta» y «Eszential»).</p>
      </div>
      <CrudTable<Center>
        resource="acc_cost_centers"
        rows={centers}
        setRows={(u) => setCenters(u)}
        blank={{ name: 'Nuevo centro', code: '' }}
        addLabel="+ Agregar centro de costo"
        csvName="centros-de-costo"
        cols={[{ key: 'code', label: 'Código', width: 90 }, { key: 'name', label: 'Nombre', width: 260 }]}
      />
    </>
  );
}
