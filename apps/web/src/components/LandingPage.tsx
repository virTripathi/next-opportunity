import { useEffect } from 'react';
import { useTheme } from '../theme/ThemeContext';
import { ArrowRight, Moon, Sun } from 'lucide-react';
import type { AuthStatusResponse } from '@runglane/shared-types';
import { BrandMark } from './BrandMark';
import { signupLabel } from './signupLabel';
import './public.css';

export function PublicBrand() {
  useEffect(() => {
    const previous = document.title;
    document.title = 'Runglane | Job discovery and application tracking';
    return () => {
      document.title = previous;
    };
  }, []);
  return (
    <a className="public-brand" href="/">
      <BrandMark size={32} showWordmark={false} />
      runglane
    </a>
  );
}

function RouteLines() {
  return (
    <svg
      className="route-lines"
      viewBox="0 0 1440 620"
      preserveAspectRatio="none"
      aria-hidden="true"
      fill="none"
      strokeWidth="6"
    >
      <g stroke="var(--accent-primary)">
        <path d="M-10000 174H126 Q142 174 158 190 L290 322 Q306 338 306 360 V407 Q306 426 325 445 L520 640" />
        <path d="M11440 336H1238 Q1218 336 1200 354 L1080 474 Q1064 490 1040 490 H870 Q850 490 850 510 V630" />
        <g fill="var(--bg-card)">
          <circle cx="126" cy="174" r="10" />
          <circle cx="306" cy="390" r="10" />
          <circle cx="1238" cy="336" r="10" />
          <circle cx="951" cy="490" r="10" />
        </g>
      </g>
      <g stroke="var(--accent-secondary)">
        <path d="M-10000 365H102 Q120 365 138 383 L233 478 Q250 495 272 495 H492 Q514 495 530 511 L645 626" />
        <path d="M11440 125H1340 Q1320 125 1300 145 L1164 281 Q1148 297 1148 320 V635" />
        <g fill="var(--bg-card)">
          <circle cx="92" cy="365" r="10" />
          <circle cx="1337" cy="125" r="10" />
          <circle cx="1148" cy="321" r="10" />
        </g>
      </g>
      <g stroke="var(--ink)" fill="var(--bg-card)" strokeWidth="5">
        <circle cx="375" cy="495" r="15" />
        <circle cx="1148" cy="406" r="15" />
      </g>
      <g fill="var(--ink)">
        <circle cx="375" cy="495" r="6" />
        <circle cx="1148" cy="406" r="6" />
      </g>
    </svg>
  );
}

export function LandingPage({
  status,
  error,
}: {
  status: AuthStatusResponse | null;
  error: string;
}) {
  const { theme, toggleTheme } = useTheme();
  const dark = theme === 'dark';
  const toggleLabel = dark ? 'Switch to light mode' : 'Switch to dark mode';
  const preview = (name: string) => '/preview/' + name + (dark ? '-dark' : '') + '.png';
  const cta = status?.registrationAllowed && (
    <a className="public-action" href="/register">
      {signupLabel(status)}
      <ArrowRight size={19} />
    </a>
  );
  return (
    <div className="public-site">
      <header>
        <PublicBrand />
        <button
          type="button"
          className="public-theme"
          onClick={toggleTheme}
          aria-label={toggleLabel}
          title={toggleLabel}
        >
          {dark ? <Sun size={20} aria-hidden /> : <Moon size={20} aria-hidden />}
        </button>
        <a className="public-login" href="/login">
          Log in
        </a>
      </header>
      <main>
        <section className="next-hero">
          <RouteLines />
          <h1 aria-label="Runglane">
            <span className="hero-mark" aria-hidden="true">
              <BrandMark size={96} showWordmark={false} />
            </span>
            <span aria-hidden="true">runglane</span>
          </h1>
          <p>
            Find jobs that match your experience.
            <br />
            Track your applications in one place.
          </p>
          {error ? (
            <p role="alert">{error}</p>
          ) : !status ? (
            <span role="status">Checking registration…</span>
          ) : (
            cta || (
              <a className="public-action" href="/login">
                Log in <ArrowRight size={19} />
              </a>
            )
          )}
        </section>
        <section className="next-discovery">
          <picture>
            <source
              media="(max-width: 660px)"
              srcSet={preview('jobs-mobile')}
              width="416"
              height="616"
            />
            <img
              width="1278"
              height="616"
              src={preview('jobs')}
              alt="Jobs workspace showing 18 ranked opportunities and five bookmarks"
            />
          </picture>
          <h2>Find roles that fit</h2>
          <p>
            Compare openings from multiple job boards, ranked against your résumé and preferences.
          </p>
        </section>
        <section className="next-feature">
          <div>
            <h2>Track each application</h2>
            <p>Follow a role from your saved list through interviews and offers.</p>
          </div>
          <img
            loading="lazy"
            width="392"
            height="436"
            src={preview('tracker')}
            alt="Application tracker with five saved roles"
          />
        </section>
        <section className="next-feature">
          <div>
            <h2>Check your match before you apply</h2>
            <p>
              Use the <a href="/extension">Chrome extension</a> to rank a job against your profile,
              see which skills match, and autofill your application.
            </p>
          </div>
          <img
            loading="lazy"
            width="422"
            height="338"
            src={preview('ranking')}
            alt="Extension match score of 8.7 out of 10, matched skills and skill gaps"
          />
        </section>
        {cta && <div className="next-join">{cta}</div>}
      </main>
      <footer>
        <span>© {new Date().getFullYear()} Runglane</span>
        <a href="/extension">Chrome extension</a>
        <a href="/login">Log in</a>
      </footer>
    </div>
  );
}
