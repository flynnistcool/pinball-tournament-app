// ⭐ „Wie bekomme ich XP?“ – Liste für die Anzeige (Handy, Reiter Turnier → 🎖️ Ränge). Werte kommen aus lib/xpRules,
// damit die Liste nie von der echten Rechnung abweicht.
import {
  XP_CLIMB,
  XP_CLIMB_MIN,
  XP_ELO_MILESTONE,
  XP_ELO_MILESTONE_FROM,
  XP_ELO_WINNER,
  XP_FEED,
  XP_ORACLE,
  XP_REPLAY,
  XP_SOLO_DAY_MAX,
  XP_SOLO_GAME,
  XP_TIP,
  XP_TIP_UNDERDOG,
  XP_WELCOME_BACK,
  XP_WELCOME_MIN_DAYS,
  XP_WELCOME_MIN_MISSED,
  winsMilestoneXp,
} from "./xpRules";

export type XpRuleLine = { icon: string; text: string; xp: string };

const WIN_STEPS = [10, 25, 50, 100, 250, 500];

export function xpRuleLines(): XpRuleLine[] {
  return [
    { icon: "🕹️", text: "Jedes Match, jeder Flipper, jedes Finale-Spiel – nach Platz (8 Spieler: 1. = 8 … 8. = 1)", xp: "1–8+" },
    { icon: "🚀", text: `Aufholjagd: die meisten Plätze im Turnier gutgemacht (mind. ${XP_CLIMB_MIN})`, xp: `+${XP_CLIMB}` },
    { icon: "📈", text: "Elo-Gewinner des Abends", xp: `+${XP_ELO_WINNER}` },
    { icon: "📈", text: `Elo-Marke zum ersten Mal geknackt (${XP_ELO_MILESTONE_FROM}, ${XP_ELO_MILESTONE_FROM + 100}, …)`, xp: `+${XP_ELO_MILESTONE}` },
    { icon: "🏆", text: "Allzeit-Highscore", xp: `+${XP_FEED.record.xp}` },
    { icon: "🥇", text: "30-Tage-Highscore", xp: `+${XP_FEED.month.xp}` },
    { icon: "💪", text: "Persönlicher Highscore", xp: `+${XP_FEED.personal.xp}` },
    { icon: "🥋", text: "Flawless Victory", xp: `+${XP_REPLAY.flawless.xp}` },
    { icon: "🧊", text: "Favoritensturz (Sieg als Außenseiter)", xp: `+${XP_FEED.upset.xp}` },
    { icon: "😈", text: "Erzfeind besiegt", xp: `+${XP_FEED.nemesisBeaten.xp}` },
    { icon: "💣", text: "Kantersieg", xp: `+${XP_REPLAY.blowout.xp}` },
    { icon: "🌟", text: "Premieren-Sieg (beim ersten Spiel an einem Flipper gleich gewonnen)", xp: `+${XP_REPLAY.premiereWin.xp}` },
    { icon: "📸", text: "Fotofinish", xp: `+${XP_REPLAY.photo.xp}` },
    {
      icon: "🎉",
      text: `Matchsieg-Meilenstein (${WIN_STEPS.map((n) => `${n}.`).join(", ")} Sieg)`,
      xp: `+${winsMilestoneXp(WIN_STEPS[0])}–${winsMilestoneXp(WIN_STEPS[WIN_STEPS.length - 1])}`,
    },
    { icon: "🔮", text: "Richtiger Tipp im Tippspiel", xp: `+${XP_TIP}` },
    { icon: "🔮", text: "Außenseiter-Tipp richtig", xp: `+${XP_TIP_UNDERDOG}` },
    { icon: "🔮", text: "Orakel des Abends (beste Tipps)", xp: `+${XP_ORACLE}` },
    { icon: "👋", text: `Willkommen zurück (nach ${XP_WELCOME_MIN_DAYS} Tagen und ${XP_WELCOME_MIN_MISSED} verpassten Turnieren)`, xp: `+${XP_WELCOME_BACK}` },
    { icon: "🎮", text: `Single Play, Arcade, Abenteuer – je Spiel (höchstens ${XP_SOLO_DAY_MAX} am Tag)`, xp: `+${XP_SOLO_GAME}` },
  ];
}
