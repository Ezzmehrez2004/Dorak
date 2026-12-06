/*
 * Footer. Milestone 2 data comes from the Express + PostgreSQL server,
 * so the Milestone 1 mock-data tools (simulate error, reset data) are gone.
 */
export default function Footer() {
  return (
    <footer className="dk-footer mt-5">
      <div className="container py-4">
        <p className="mb-0 small">
          <strong>Dorak, course demo (Milestone 2).</strong> Shops, barbers and demo accounts are sample data stored in
          PostgreSQL. No payments are taken and no real SMS is sent.
        </p>
      </div>
    </footer>
  );
}
