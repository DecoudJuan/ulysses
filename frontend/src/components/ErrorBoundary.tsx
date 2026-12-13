import { Component, type ReactNode } from "react";

/**
 * The last line: a page that fails to load (a chunk gone after a redeploy, a
 * dropped connection while loading) or throws while drawing shows this, with a
 * way out, instead of a blank screen.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error("ulysses: the page failed:", error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      // Inline layout: the stylesheet may be in the chunk that failed to load.
      <div className="full-screen-notice" role="alert" style={{ maxWidth: 560, margin: "15vh auto", padding: 24, fontFamily: "system-ui, sans-serif" }}>
        <h2>Algo falló al mostrar esta página</h2>
        <p>
          Puede ser la conexión o una versión nueva de la demo. Recargá la página: tu llave del agente y tu historial
          quedan guardados en este navegador.
        </p>
        <p>
          <button type="button" className="btn btn-primary" onClick={() => location.reload()}>
            Recargar
          </button>
        </p>
      </div>
    );
  }
}
