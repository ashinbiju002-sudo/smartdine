import Link from "next/link";
import { Icon, Logo } from "./Icon";

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="container">
        <div className="cols">
          <div className="stack-sm">
            <Link href="/" className="brand" aria-label="SmartDine home">
              <Logo />
            </Link>
            <p style={{ color: "var(--faint)", maxWidth: 360, fontSize: "0.92rem", marginTop: 12 }}>
              Restaurant reservations, pre-ordering and dining management for Kochi, with availability and
              recommendations computed from live booking data.
            </p>
            <Link href="/deals" className="eco">
              <Icon name="leaf" /> Rescue surplus food at a discount
            </Link>
          </div>
          <div>
            <h4>Dine</h4>
            <ul>
              <li><Link href="/restaurants">Explore restaurants</Link></li>
              <li><Link href="/map">Explore on the map</Link></li>
              <li><Link href="/autopilot">Autopilot meal planner</Link></li>
              <li><Link href="/compare">Compare restaurants</Link></li>
              <li><Link href="/deals">Surplus food deals</Link></li>
            </ul>
          </div>
          <div>
            <h4>Plan together</h4>
            <ul>
              <li><Link href="/groups">Group dining</Link></li>
              <li><Link href="/assistant">Dining assistant</Link></li>
              <li><Link href="/dashboard">My reservations</Link></li>
              <li><Link href="/favorites">Favourites</Link></li>
            </ul>
          </div>
          <div>
            <h4>For restaurants</h4>
            <ul>
              <li><Link href="/register/partner">List your restaurant</Link></li>
              <li><Link href="/partner">Partner dashboard</Link></li>
              <li><Link href="/partner-terms">Partner terms</Link></li>
              <li><Link href="/privacy">Privacy policy</Link></li>
              <li><Link href="/login">Sign in</Link></li>
            </ul>
          </div>
        </div>
        <div className="legal row-between">
          <span>© {new Date().getFullYear()} SmartDine · Final-year project demo. Restaurants and data are fictional.</span>
          <span>Photos: Unsplash (see docs/IMAGE_CREDITS.md)</span>
        </div>
      </div>
    </footer>
  );
}
