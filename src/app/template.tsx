/** Re-mounted on every navigation, so each page fades in (a light page transition). */
export default function Template({ children }: { children: React.ReactNode }) {
  return (
    <main id="main" className="site-main" tabIndex={-1}>
      <div className="container page-enter">{children}</div>
    </main>
  );
}
