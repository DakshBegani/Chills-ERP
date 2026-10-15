import { prisma } from "@/lib/db";

export default async function DashboardPage() {
  const [totalParties, totalRoutes, missingPhoneCount, dealerCount] = await Promise.all([
    prisma.party.count(),
    prisma.route.count(),
    prisma.party.count({ where: { OR: [{ phone: "" }, { phone: "0" }] } }),
    prisma.party.count({ where: { category: "DEALER" } })
  ]);
  const dashboardStats = [
    { label: "Parties", value: totalParties.toLocaleString("en-IN"), detail: "Ready for billing", trend: "Live" },
    { label: "Routes", value: totalRoutes.toLocaleString("en-IN"), detail: "Available for delivery", trend: "Routes" },
    { label: "Phone Cleanup", value: missingPhoneCount.toLocaleString("en-IN"), detail: "Pending contact review", trend: "Review" },
    { label: "Dealer Parties", value: dealerCount.toLocaleString("en-IN"), detail: "Mapped customer base", trend: "Primary" }
  ];

  return (
    <>
      <header className="page-header hero-panel brand-hero">
        <div>
          <h1>Dashboard</h1>
        </div>
        <div className="brand-hero-art">
          <img src="/brand/chills-logo.png" alt="Chills Amore logo" />
          <a className="button primary glow" href="/orders">Add Order</a>
        </div>
      </header>

      <section className="grid stats-grid">
        {dashboardStats.map((stat) => (
          <article className="stat-card" key={stat.label}>
            <span>{stat.trend}</span>
            <strong>{stat.value}</strong>
            <p>{stat.label}</p>
          </article>
        ))}
      </section>
    </>
  );
}
