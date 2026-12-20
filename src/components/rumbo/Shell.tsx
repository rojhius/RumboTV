import { Link, useRouterState } from "@tanstack/react-router";
import {
  Tv,
  Clapperboard,
  Heart,
  History,
  Sun,
  Moon,
  Menu,
  ArrowUpRight,
  Radio,
  ChevronRight,
  ShieldCheck,
  Globe2,
  X,
} from "lucide-react";
import { useState } from "react";
import { useLibrary } from "./Library";
import headerLogo from "@/assets/rumbo-logo-header.png";
import fullLogo from "@/assets/rumbo-logo.png";
export function Logo() {
  return <img className="uploaded-logo" src={headerLogo} width="152" height="26" alt="RumboTV" />;
}
const sections = [
  { to: "/", label: "Canales TV", icon: Tv },
  { to: "/cine", label: "Cine y series", icon: Clapperboard },
] as const;
const libraries = [
  { to: "/favoritos", label: "Favoritos", icon: Heart },
  { to: "/historial", label: "Historial", icon: History },
] as const;
export function Shell({ children }: { children: React.ReactNode }) {
  const { theme, toggleTheme, ready, favorites } = useLibrary();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const [menu, setMenu] = useState(false);
  const [about, setAbout] = useState(false);
  return (
    <>
      <header className="topbar">
        <div className="brand-area">
          <button
            className="icon-button menu-button"
            aria-label={menu ? "Cerrar menú" : "Abrir menú"}
            onClick={() => setMenu(!menu)}
          >
            <Menu size={20} />
          </button>
          <Link to="/" aria-label="Inicio de RumboTV">
            <Logo />
          </Link>
        </div>
        <div className="header-note">
          <span className="tiny-status" /> Televisión libre. A tu manera.
        </div>
        <div className="header-actions">
          <span className="no-account">
            <ShieldCheck size={15} /> Sin registro
          </span>
          <button
            className="icon-button"
            aria-label={theme === "dark" ? "Activar modo claro" : "Activar modo oscuro"}
            onClick={toggleTheme}
            disabled={!ready}
          >
            {theme === "dark" ? <Sun size={20} /> : <Moon size={20} />}
          </button>
          <button className="about-button" onClick={() => setAbout(true)}>
            Sobre RumboTV <ArrowUpRight size={14} />
          </button>
        </div>
      </header>
      <aside className={`sidebar ${menu ? "sidebar-open" : ""}`}>
        <div className="nav-caption">EXPLORAR</div>
        <nav aria-label="Navegación principal">
          {sections.map(({ to, label, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              className={`nav-item ${path === to || (to === "/" && path.startsWith("/ver")) ? "active" : ""}`}
              onClick={() => setMenu(false)}
            >
              <Icon size={20} />
              <span>{label}</span>
              {path === to && <ChevronRight size={14} />}
            </Link>
          ))}
        </nav>
        <div className="sidebar-divider" />
        <div className="nav-caption">TU BIBLIOTECA</div>
        <nav aria-label="Tu biblioteca">
          {libraries.map(({ to, label, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              onClick={() => setMenu(false)}
              className={`nav-item ${path === to ? "active" : ""}`}
            >
              <Icon size={20} />
              <span>{label}</span>
              {to === "/favoritos" && favorites.length > 0 && (
                <span className="nav-count">{favorites.length}</span>
              )}
            </Link>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="open-tv">
            <Globe2 size={23} />
            <span>
              Una ventana al mundo.
              <br />
              <small>Siempre en abierto.</small>
            </span>
          </div>
          <p>
            Sin suscripciones.
            <br />
            Sin complicaciones.
          </p>
          <Link className="admin-link" to="/admin">
            <ShieldCheck size={14} /> Administración
          </Link>
          <div className="sidebar-version">RUMBO TV</div>
        </div>
      </aside>
      {menu && (
        <button
          className="menu-backdrop"
          aria-label="Cerrar menú lateral"
          onClick={() => setMenu(false)}
        />
      )}
      <div className="main-area">
        {children}
        <footer className="site-footer">
          <Radio size={15} />
          <p>
            RumboTV solo enlaza a emisiones públicas en abierto y a obras de dominio público o con
            licencia libre.
            <br />
            Los canales pertenecen a sus respectivos titulares.
          </p>
          <span>HECHO PARA VER.</span>
        </footer>
      </div>
      <nav className="bottom-nav" aria-label="Navegación móvil">
        {[...sections, ...libraries].map(({ to, label, icon: Icon }) => (
          <Link key={to} to={to} className={path === to ? "active" : ""}>
            <Icon size={20} />
            <span>{label}</span>
          </Link>
        ))}
      </nav>
      {about && (
        <div className="modal-backdrop" onClick={() => setAbout(false)}>
          <section
            className="modal about-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Sobre RumboTV"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="icon-button modal-close"
              aria-label="Cerrar información"
              onClick={() => setAbout(false)}
            >
              <X />
            </button>
            <img
              className="about-logo"
              src={fullLogo}
              alt="Logo de RumboTV"
              width="770"
              height="540"
            />
            <h2>La televisión, en abierto</h2>
            <p>
              RumboTV reúne emisiones públicas y obras con licencia libre. Los vídeos se reproducen
              directamente desde las fuentes originales, sin alojarlos ni modificar la señal.
            </p>
            <p>
              La disponibilidad puede cambiar según tu ubicación y los derechos de cada emisión. Los
              contenidos importados se revisan antes de publicarse.
            </p>
            <button className="primary-button" onClick={() => setAbout(false)}>
              Entendido
            </button>
          </section>
        </div>
      )}
    </>
  );
}
