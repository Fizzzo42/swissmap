import { formatPrice } from "./price";
import type { ProviderStats } from "./stats";

type Props = {
  rows: ProviderStats[];
  whenLabel: string;
};

export function StatsView({ rows, whenLabel }: Props) {
  const ranked = [...rows]
    .filter((row) => row.median != null)
    .sort((a, b) => (a.median ?? 99) - (b.median ?? 99));
  const winner = ranked[0];

  return (
    <section className="stats">
      <div className="stats-head">
        <p className="eyebrow">Price comparison</p>
        <h2>Which app is usually cheapest?</h2>
        <p className="muted">
          Compared at {whenLabel}. Median prices ignore unknown and free stations. “Cheapest nearby”
          is how often a network has the lowest priced charger within 10 km.
        </p>
        {winner ? (
          <p className="stats-lead">
            {winner.label} currently has the lowest median price at {formatPrice(winner.median)} CHF/kWh.
          </p>
        ) : null}
      </div>
      <div className="stats-table-wrap">
        <table className="stats-table">
          <thead>
            <tr>
              <th>Network</th>
              <th>Median</th>
              <th>Average</th>
              <th>Cheapest nearby</th>
              <th>Priced</th>
            </tr>
          </thead>
          <tbody>
            {ranked.map((row) => (
              <tr key={row.id}>
                <td>
                  <strong>{row.label}</strong>
                  <small>
                    {row.stations} stations
                    {row.unknown ? ` · ${row.unknown} unknown` : ""}
                  </small>
                </td>
                <td>{formatPrice(row.median)}</td>
                <td>{formatPrice(row.average)}</td>
                <td>{row.cheapestShare == null ? "–" : `${Math.round(row.cheapestShare * 100)}%`}</td>
                <td>
                  {row.priced}/{row.stations}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">
        JOYA subscription discounts are not included. Confirm the price in the operator app before you sign up or charge.
      </p>
    </section>
  );
}
