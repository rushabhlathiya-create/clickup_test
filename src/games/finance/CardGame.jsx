import { memo, useCallback, useEffect, useMemo } from "react";
import { CARDS, DECK_MAX, DECK_MIN, MAX_LEVEL, PACKS, buyPack, cardScore, cardStats, collectionValue, createGame, endTurn, validate, manaFor, nextMatch, playCard, sellCard, sellValue, startBattle, toggleDeck, upgradeCard, upgradeCost } from "./cardLogic.js";
import { isSaved, newSeed } from "./common.js";
import { Frame, Meter, Panel } from "./parts.jsx";
import useUiGame from "./useUiGame.js";

const effectText = (c) => [c.dmg && `${c.dmg} dmg${c.pierce ? " (pierce)" : ""}`, c.shield && `${c.shield} shield`, c.heal && `${c.heal} heal`, c.mana && `+${c.mana} mana`].filter(Boolean).join(", ");

const CollectionCard = memo(function CollectionCard({ card, inDeck, coins, locked, onToggle, onUpgrade, onSell }) {
  const c = cardStats(card.id, card.level);
  const up = upgradeCost(card);
  return (
    <li className={`fin-card fin-card--${c.rarity}${inDeck ? " is-deck" : ""}`}>
      <span><span className="fin-card__cost" title="Mana cost">{c.cost}</span><span className="fin-card__icon" aria-hidden="true">{c.icon}</span></span>
      <strong>{c.name} <span className="fin-muted">L{card.level}</span></strong>
      <span className="fin-muted">{c.rarity} - {effectText(c)}</span>
      <button className="gx-btn" aria-pressed={inDeck} disabled={locked} onClick={() => onToggle(card.uid)}>{inDeck ? "In deck" : "Add to deck"}</button>
      <button className="gx-btn" disabled={locked || card.level >= MAX_LEVEL || coins < up} onClick={() => onUpgrade(card.uid)}>{card.level >= MAX_LEVEL ? "Max level" : `Upgrade ${up}`}</button>
      <button className="gx-btn fin-btn-danger" disabled={locked} onClick={() => onSell(card.uid)}>Sell {sellValue(card)}</button>
    </li>
  );
});

const HandCard = memo(function HandCard({ card, index, mana, onPlay }) {
  const c = cardStats(card.id, card.level);
  return (
    <li>
      <button className={`fin-card fin-card--${c.rarity}`} disabled={c.cost > mana} onClick={() => onPlay(card.uid)} aria-keyshortcuts={String(index + 1)}>
        <span><span className="fin-card__cost">{c.cost}</span><span className="fin-card__icon" aria-hidden="true">{c.icon}</span></span>
        <strong>{index + 1}. {c.name} L{card.level}</strong>
        <span className="fin-muted">{effectText(c)}</span>
      </button>
    </li>
  );
});

function CardGame({ settings, saved, paused, onScore, onSnapshot, onFinish }) {
  const { state, act } = useUiGame({
    init: () => (isSaved(saved, "card", validate) ? saved : createGame({ settings, seed: newSeed() })),
    scoreOf: cardScore, levelOf: (s) => s.played + 1, paused, onScore, onSnapshot, onFinish,
  });
  const onToggle = useCallback((uid) => act(toggleDeck, uid), [act]);
  const onUpgrade = useCallback((uid) => act(upgradeCard, uid), [act]);
  const onSell = useCallback((uid) => act(sellCard, uid), [act]);
  const onPlay = useCallback((uid) => act(playCard, uid), [act]);
  const byUid = useMemo(() => new Map(state.collection.map((c) => [c.uid, c])), [state.collection]);
  const battle = state.battle;

  useEffect(() => {
    if (state.phase !== "battle" || paused) return undefined;
    const onKey = (e) => {
      if (e.target.closest?.("input, select, textarea") || e.ctrlKey || e.metaKey || e.altKey) return;
      const n = Number(e.key);
      if (n >= 1 && n <= 4 && battle.hand[n - 1] != null) act(playCard, battle.hand[n - 1]);
      else if (e.key === "e" || e.key === "E") act(endTurn);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state.phase, battle, paused, act]);

  const stats = [
    { label: "Coins", value: state.coins }, { label: "Wins", value: `${state.wins}/${state.played}`, tone: "ok" },
    { label: "Match", value: `${Math.min(state.played + 1, state.matches)}/${state.matches}` }, { label: "Collection value", value: collectionValue(state) },
  ];

  return (
    <Frame stats={stats} notice={state.notice}>
      {state.phase === "shop" && (
        <>
          <div className="fin-grid">
            <Panel title="Card shop">
              <div className="fin-row">
                {Object.entries(PACKS).map(([k, p]) => (
                  <button key={k} className="gx-btn" disabled={Boolean(state.over) || state.coins < p.cost} onClick={() => act(buyPack, k)}>{p.label} ({p.cost})</button>
                ))}
              </div>
              <p className="fin-muted">Each pack holds 3 cards. Premium packs are rare or better. Upgrades add 25% power per level.</p>
            </Panel>
            <Panel title="Match">
              <p className="fin-muted">Deck: {state.deck.length} cards ({DECK_MIN}-{DECK_MAX} allowed). Win {Math.ceil(state.matches * 0.5)} of {state.matches} matches to complete the season.</p>
              <button className="gx-btn gx-btn--primary" disabled={Boolean(state.over) || state.deck.length < DECK_MIN} onClick={() => act(startBattle)}>Start match {state.played + 1}</button>
            </Panel>
          </div>
          <Panel title={`Collection (${state.collection.length})`}>
            <ul className="fin-cards" style={{ listStyle: "none", margin: 0, padding: 0 }}>
              {state.collection.map((card) => (
                <CollectionCard key={card.uid} card={card} inDeck={state.deck.includes(card.uid)} coins={state.coins} locked={Boolean(state.over)} onToggle={onToggle} onUpgrade={onUpgrade} onSell={onSell} />
              ))}
            </ul>
          </Panel>
        </>
      )}
      {state.phase === "battle" && battle && (
        <>
          <div className="fin-grid">
            <Panel title="You">
              <Meter label="HP" value={Math.max(0, battle.php)} max={20} tone="ok" />
              <p>Shield {battle.pshield} - Mana {battle.mana}/{manaFor(battle.round)}+</p>
            </Panel>
            <Panel title={`Dealer (tier ${battle.tier})`}>
              <Meter label="HP" value={Math.max(0, battle.ehp)} max={battle.maxEhp} tone="bad" />
              <p>Shield {battle.eshield} - Round {battle.round}/8</p>
            </Panel>
          </div>
          <Panel title="Your hand">
            <ul className="fin-cards" style={{ listStyle: "none", margin: 0, padding: 0 }}>
              {battle.hand.map((uid, i) => <HandCard key={uid} card={byUid.get(uid)} index={i} mana={battle.mana} onPlay={onPlay} />)}
            </ul>
            {battle.hand.length === 0 && <p className="fin-muted">No cards left this round.</p>}
            <div className="fin-row"><button className="gx-btn gx-btn--primary" onClick={() => act(endTurn)} aria-keyshortcuts="e">End turn (E)</button></div>
          </Panel>
          <Panel title="Battle log">
            <ul className="fin-list" aria-live="polite">{battle.log.slice(-6).map((l, i) => <li key={`${battle.log.length}-${i}`}>{l}</li>)}</ul>
          </Panel>
        </>
      )}
      {state.phase === "result" && state.lastResult && (
        <Panel title={state.lastResult.outcome === "win" ? "Victory" : state.lastResult.outcome === "draw" ? "Draw" : "Defeat"}>
          <p>You earned {state.lastResult.reward} coins. Final HP: you {state.lastResult.php}, dealer {state.lastResult.ehp}.</p>
          <ul className="fin-list">{state.lastResult.log.map((l, i) => <li key={i}>{l}</li>)}</ul>
          <div className="fin-row"><button className="gx-btn gx-btn--primary" onClick={() => act(nextMatch)}>{state.played >= state.matches ? "Finish season" : "Back to shop"}</button></div>
        </Panel>
      )}
      <p className="fin-muted">{Object.keys(CARDS).length} card types to discover.</p>
    </Frame>
  );
}

export default memo(CardGame);
