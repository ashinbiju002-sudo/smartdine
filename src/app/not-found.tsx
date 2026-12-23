import { ButtonLink } from "@/components/ButtonLink";
import { Icon } from "@/components/Icon";

export default function NotFound() {
  return (
    <div className="empty" style={{ marginTop: 32, padding: "64px 16px" }}>
      <Icon name="compass" />
      <h1 style={{ margin: 0 }}>Page not found</h1>
      <p style={{ margin: 0 }}>That page doesn&apos;t exist, or the listing isn&apos;t available.</p>
      <div className="row" style={{ justifyContent: "center", marginTop: 8 }}>
        <ButtonLink href="/restaurants" className="btn btn-gold">
          Explore restaurants
        </ButtonLink>
        <ButtonLink href="/" className="btn btn-ghost">
          Home
        </ButtonLink>
      </div>
    </div>
  );
}
