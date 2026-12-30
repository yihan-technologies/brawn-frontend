import { ArrowRight, RadioTower, Sparkles } from 'lucide-react';

/**
 * Unauthenticated entry screen. The workspace itself is only shown after the
 * visitor chooses the local demo or signs in to a live Comuniti.
 */
export function LandingPage({
  onEnterDemo,
  onLoginLive,
}: {
  onEnterDemo: () => void;
  onLoginLive: () => void;
}) {
  return (
    <main className="landing-page" aria-label="Welcome to Brawn">
      <div className="landing-frame">
        <header className="landing-header">
          <img src="/brawn-mark.svg" alt="" width={52} height={52} />
          <div>
            <p className="eyebrow">Brawn</p>
            <h1>Think in threads.</h1>
            <p className="landing-lede">
              Choose how you want to enter: explore a seeded workspace in this browser, or sign in to a real
              Comuniti.
            </p>
          </div>
        </header>

        <div className="landing-cards">
          <button type="button" className="landing-card landing-card--demo" onClick={onEnterDemo}>
            <span className="landing-card__icon" aria-hidden="true">
              <Sparkles size={22} />
            </span>
            <span className="landing-card__body">
              <span className="landing-card__title">Enter the demo</span>
              <span className="landing-card__text">
                Explore the seeded local preview workspace. No account, server or key is needed.
              </span>
            </span>
            <span className="landing-card__cta">
              Open demo <ArrowRight size={16} aria-hidden="true" />
            </span>
          </button>

          <button type="button" className="landing-card landing-card--live" onClick={onLoginLive}>
            <span className="landing-card__icon" aria-hidden="true">
              <RadioTower size={22} />
            </span>
            <span className="landing-card__body">
              <span className="landing-card__title">Login to a live Comuniti</span>
              <span className="landing-card__text">
                Use network credentials and a signing key to open a real workspace, or create a new Comuniti.
              </span>
            </span>
            <span className="landing-card__cta">
              Connect live <ArrowRight size={16} aria-hidden="true" />
            </span>
          </button>
        </div>
      </div>
    </main>
  );
}
