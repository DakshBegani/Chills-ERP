type StatCardProps = {
  label: string;
  value: string;
  detail: string;
  trend: string;
};

export function StatCard({ label, value, detail, trend }: StatCardProps) {
  return (
    <article className="stat-card">
      <div>
        <p className="eyebrow">{label}</p>
        <strong>{value}</strong>
      </div>
      <span>{trend}</span>
      <p>{detail}</p>
    </article>
  );
}
