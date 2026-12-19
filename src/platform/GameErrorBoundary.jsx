import { Component } from "react";
import { clearProgress } from "../data/gameDb.js";

// Keeps a crashing game (bad code or an unusable saved run) from blanking the whole app.
export default class GameErrorBoundary extends Component {
  state = { error: null, attempt: 0 };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error) {
    console.error(error);
  }

  discardAndRetry = () => {
    clearProgress(this.props.gameId).catch(() => {});
    this.setState((s) => ({ error: null, attempt: s.attempt + 1 }));
  };

  render() {
    if (!this.state.error) return <div key={this.state.attempt} style={{ display: "contents" }}>{this.props.children}</div>;
    return (
      <div className="gx-center" role="alert">
        <p>Something went wrong in this game.</p>
        <div className="gx-row">
          <button className="gx-btn" onClick={this.discardAndRetry}>Discard saved game and retry</button>
          <button className="gx-btn gx-btn--primary" onClick={this.props.onExit}>Back to games</button>
        </div>
      </div>
    );
  }
}
