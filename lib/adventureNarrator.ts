// 📖 Erzähler im Abenteuer (Schritt 15, Nutzer 2026-11-29): macht aus den nüchternen Tagebuch-Zeilen
// (state.log, lib/adventure.ts withLog) kleine, ausgeschmückte Erzähltexte.
// - reine Funktion, gleiche Eingabe → gleicher Text (Variante per Hash aus Zeit + Text):
//   Ticker (Server) und "📖 Ganze Geschichte" (iPad) zeigen also wortgleich dasselbe
// - Zahlen/Fakten (Gold, ⭐, ❤️ …) bleiben am Ende erhalten
// - unbekannte Zeilen: Originaltext (nichts geht verloren)

import type { AdvLogEntry } from "@/lib/adventure";

export type Narration = {
  /** kurze Überschrift (Ticker: fett) */
  title: string;
  /** Erzähltext */
  story: string;
  /** wichtiger Moment (Sieg, Niederlage, Game Over, Kapitel …) */
  big: boolean;
};

type Rule = {
  re: RegExp;
  title: string | ((m: RegExpMatchArray) => string);
  big?: boolean;
  /** Varianten; h = Name des Helden, m = Treffer der RegExp */
  v: ((h: string, m: RegExpMatchArray) => string)[];
};

function hash(s: string): number {
  let x = 0;
  for (let i = 0; i < s.length; i++) x = (x * 31 + s.charCodeAt(i)) | 0;
  return x >>> 0;
}

/** Anhang mit Fakten in Klammern, falls vorhanden */
const facts = (s: string | undefined) => {
  const t = String(s ?? "").trim().replace(/^[–·\s]+/, "").replace(/\.$/, "");
  return t ? ` (${t})` : "";
};

const RULES: Rule[] = [
  // ── Start / Ankunft / Speichern ─────────────────────────────────────────
  {
    re: /^Das Abenteuer beginnt in (.+)\.$/,
    title: "Das Abenteuer beginnt",
    v: [
      (h, m) => `Der Morgen dämmert über ${m[1]}. ${h} schnürt die Stiefel, lockert die Flipperfinger – das Abenteuer beginnt!`,
      (h, m) => `In ${m[1]} krähen die Hähne. ${h} schultert das Bündel und blickt hinaus ins Unbekannte. Es geht los!`,
      (h, m) => `Ein letzter Blick zurück auf ${m[1]} – dann zieht ${h} los. Wer weiß, was hinter dem nächsten Hügel wartet?`,
    ],
  },
  {
    re: /^Mit dem Fluchttrank entkommen – (.+) erreicht\.$/,
    title: (m) => m[1],
    v: [
      (h, m) => `Ein Schluck, ein Blitz, eine Rauchwolke – und ${h} steht keuchend in ${m[1]}. Gerade noch entkommen!`,
      (h, m) => `Der Fluchttrank brennt in der Kehle, die Welt dreht sich … und plötzlich ist ${h} in ${m[1]}. Puh.`,
    ],
  },
  {
    re: /^(.+) erreicht\.$/,
    title: (m) => m[1],
    v: [
      (h, m) => `Staub auf den Stiefeln, Neugier im Blick: ${h} erreicht ${m[1]}.`,
      (h, m) => `Nach einem langen Marsch taucht ${m[1]} vor ${h} auf.`,
      (h, m) => `Endlich – ${m[1]}! ${h} sieht sich vorsichtig um.`,
      (h, m) => `Der Weg macht eine letzte Biegung, dann liegt ${m[1]} vor ${h}.`,
    ],
  },
  {
    re: /^Die Tür fällt hinter dir zu – in (.+) gibt es keinen Rückzug!$/,
    title: "Kein Zurück!",
    v: [
      (_h, m) => `Krachend fällt die Tür ins Schloss. In ${m[1]} gibt es kein Zurück mehr – nur noch vorwärts!`,
      (h, m) => `Hinter ${h} rastet ein schwerer Riegel ein. ${m[1]} lässt niemanden einfach so gehen …`,
    ],
  },
  {
    re: /^Gespeichert in (.+)\.$/,
    title: "Speicherpunkt",
    v: [
      (h, m) => `${h} ritzt eine Kerbe in den Türrahmen von ${m[1]}. Falls etwas schiefgeht – hier geht es weiter.`,
      (h, m) => `In ${m[1]} fühlt sich ${h} sicher. Ein guter Ort, um neu anzufangen, falls nötig.`,
    ],
  },
  {
    re: /^Deine Zauber haben sich aufgeladen\.$/,
    title: "Zauber aufgeladen",
    v: [
      (h) => `Ein Kribbeln in den Fingerspitzen: Die Zauber von ${h} sind wieder voll aufgeladen.`,
      (h) => `Funken tanzen um die Hände von ${h} – die Zauberkraft ist zurück.`,
    ],
  },
  {
    re: /^In (.+) gerastet(.*?): (\d+)\/(\d+) Herzen\.(.*)$/,
    title: "Rast",
    v: [
      (h, m) => `Am knisternden Feuer in ${m[1]} kommt ${h} wieder zu Kräften: ${m[3]}/${m[4]} ❤️.${m[5] ? " " + m[5].trim() : ""}${facts(m[2].replace(/[()]/g, ""))}`,
      (h, m) => `Eine warme Suppe, ein weiches Bett – ${h} erholt sich in ${m[1]}: ${m[3]}/${m[4]} ❤️.${m[5] ? " " + m[5].trim() : ""}${facts(m[2].replace(/[()]/g, ""))}`,
    ],
  },
  {
    re: /^Abend beendet(?: in| – weiter geht's am Speicherpunkt) (.+)\.$/,
    title: "Der Abend endet",
    v: [
      (h, m) => `Die Lichter der Flipper erlöschen. ${h} ruht sich in ${m[1]} aus – morgen geht die Reise weiter.`,
      (h, m) => `Die Sterne stehen schon hoch. ${h} legt sich in ${m[1]} schlafen und träumt von Multiballs.`,
    ],
  },

  // ── Unterwegs ───────────────────────────────────────────────────────────
  {
    re: /^Unterwegs nach (.+): Räuber!$/,
    title: "Überfall!",
    v: [
      (h, m) => `Auf dem Weg nach ${m[1]} springen Räuber aus dem Gebüsch! „Gold oder Kampf, ${h}!“`,
      (h, m) => `Ein Pfiff, dann stehen sie da: Räuber versperren ${h} den Weg nach ${m[1]}.`,
    ],
  },
  {
    re: /^Unterwegs nach (.+): Wilde Tiere!$/,
    title: "Wilde Tiere!",
    v: [
      (h, m) => `Ein Knurren im Unterholz – wilde Tiere versperren ${h} den Weg nach ${m[1]}!`,
      (_h, m) => `Gelbe Augen leuchten im Dickicht. Auf dem Weg nach ${m[1]} wird es gefährlich …`,
    ],
  },
  {
    re: /^Unterwegs nach (.+): Wandernder Händler$/,
    title: "Ein Händler",
    v: [
      (h, m) => `Auf halbem Weg nach ${m[1]} klappert ein Karren heran. Ein wandernder Händler winkt ${h} zu und breitet seine Waren aus.`,
      (_h, m) => `„Psst! Seltene Ware, gute Preise!“ – mitten auf dem Weg nach ${m[1]} steht ein Händler mit prall gefülltem Koffer.`,
    ],
  },
  {
    re: /^Unterwegs nach (.+): Schatzfund!$/,
    title: "Etwas glitzert …",
    v: [
      (_h, m) => `Am Wegesrand nach ${m[1]} glitzert etwas im Gras …`,
      (h, m) => `${h} stolpert über eine Wurzel – und darunter, auf dem Weg nach ${m[1]}, schimmert etwas Goldenes.`,
    ],
  },
  {
    re: /^Unterwegs nach (.+): Falle!$/,
    title: "Eine Falle!",
    v: [
      (_h, m) => `Ein falscher Schritt auf dem Weg nach ${m[1]} – klack! Eine Falle schnappt zu.`,
      (h, m) => `Der Boden gibt nach! ${h} ist auf dem Weg nach ${m[1]} in eine Falle getappt.`,
    ],
  },
  {
    re: /^Unterwegs nach (.+): Glücksrad$/,
    title: "Das Glücksrad",
    v: [
      (_h, m) => `Mitten auf dem Weg nach ${m[1]} steht ein knarzendes Glücksrad. Ein Schild daran: „Dreh mich!“`,
      (h, m) => `Ein Gaukler mit Glücksrad lächelt ${h} an: „Ein Dreh, bevor du nach ${m[1]} gehst?“`,
    ],
  },
  {
    re: /^Unterwegs nach (.+): Abkürzung entdeckt$/,
    title: "Ein geheimer Pfad",
    v: [
      (h, m) => `Auf dem Weg nach ${m[1]} entdeckt ${h} einen schmalen, überwucherten Pfad …`,
      (_h, m) => `Zwischen zwei Felsen auf dem Weg nach ${m[1]} zweigt ein kaum sichtbarer Weg ab.`,
    ],
  },
  {
    re: /^Beim wandernden Händler gekauft: (.+) \((.+)\)\.$/,
    title: "Handel",
    v: [
      (h, m) => `Münzen klimpern, der Händler grinst: ${h} ersteht ${m[1]}. (${m[2]})`,
      (h, m) => `„Eine ausgezeichnete Wahl!“ – ${h} packt ${m[1]} ein. (${m[2]})`,
    ],
  },
  {
    re: /^Der Händler zieht weiter\.$/,
    title: "Der Händler zieht weiter",
    v: [
      () => `Der Händler zuckt mit den Schultern, schultert seinen Koffer und verschwindet pfeifend im Nebel.`,
      () => `„Vielleicht beim nächsten Mal!“ – knarrend rollt der Karren des Händlers davon.`,
    ],
  },
  {
    re: /^Schatz: (.+)$/,
    title: "Schatz!",
    v: [(h, m) => `Mit klopfendem Herzen öffnet ${h} das Bündel: ${m[1]}`, (h, m) => `${h} gräbt ein wenig – und tatsächlich! ${m[1]}`],
  },
  {
    re: /^Schatz gefunden: (.+)$/,
    title: "Schatz!",
    v: [
      (h, m) => `Der Deckel der Truhe knarrt. Darin funkelt es: ${m[1]}. ${h} strahlt.`,
      (h, m) => `${h} hebt den schweren Deckel an – ${m[1]}!`,
    ],
  },
  {
    re: /^Die Truhe ist leer\.$/,
    title: "Leere Truhe",
    v: [(h) => `${h} öffnet die Truhe … nur Staub und eine tote Spinne. Schade.`, () => `Die Truhe ist leer. Jemand war schneller.`],
  },
  {
    re: /^Falle! (.+)$/,
    title: "Autsch!",
    v: [(h, m) => `Klack! ${h} hat die Falle zu spät bemerkt. ${m[1]}`, (h, m) => `Ein Seil, ein Netz, ein Fluch – ${h} kämpft sich frei. ${m[1]}`],
  },
  {
    re: /^Glücksrad: gewonnen! (.+)$/,
    title: "Glück gehabt!",
    v: [(h, m) => `Das Rad dreht und dreht … und bleibt auf dem Kleeblatt stehen! ${h} jubelt. ${m[1]}`, (h, m) => `Fortuna lächelt ${h} an! ${m[1]}`],
  },
  {
    re: /^Glücksrad: verloren\. (.+)$/,
    title: "Pech gehabt",
    v: [(h, m) => `Das Rad klackert aus … auf dem Totenkopf. ${h} seufzt. ${m[1]}`, (h, m) => `Fortuna hat heute keine Lust auf ${h}. ${m[1]}`],
  },
  {
    re: /^Am Glücksrad vorbeigegangen\.$/,
    title: "Kein Risiko",
    v: [(h) => `${h} schüttelt den Kopf und geht am Glücksrad vorbei. Sicher ist sicher.`],
  },
  {
    re: /^Gruppenkampf: (.+)$/,
    title: "Seite an Seite",
    v: [
      (_h, m) => `Zwei Flipper, ein Gegner – die Gruppe kämpft gleichzeitig: ${m[1]}.`,
      (_h, m) => `Schulter an Schulter stellt sich die Gruppe dem Kampf: ${m[1]}.`,
    ],
  },
  {
    re: /^Abkürzung genommen: über einen geheimen Pfad nach (.+)\.$/,
    title: "Der geheime Pfad",
    v: [
      (h, m) => `${h} folgt dem überwucherten Pfad – Dornen, Wurzeln, ein Bach … und plötzlich steht ${h} in ${m[1]}.`,
      (h, m) => `Mutig biegt ${h} ab. Der schmale Weg windet sich durchs Dickicht und endet in ${m[1]}.`,
    ],
  },
  {
    re: /^Abkürzung entdeckt: (.+) ist jetzt auf der Karte zu sehen\.$/,
    title: "Neuer Ausblick",
    v: [
      (h, m) => `Der geheime Pfad führt auf einen Hügel – von hier oben sieht ${h} ${m[1]}!`,
      (_h, m) => `Zwischen den Bäumen öffnet sich der Blick: In der Ferne liegt ${m[1]}.`,
    ],
  },
  {
    re: /^Ein schöner Pfad – aber hier gibt es nichts Neues mehr\.$/,
    title: "Ein schöner Pfad",
    v: [(h) => `Vogelgezwitscher, Sonnenflecken, Moos unter den Füßen – ${h} genießt den Pfad. Neues gibt es hier aber nicht.`],
  },

  // ── Kampf ───────────────────────────────────────────────────────────────
  {
    re: /^Kampf unterwegs gegen (.+?)(?: an (.+))?\.$/,
    title: "Kampf unterwegs!",
    v: [
      (h, m) => `Kein Ausweichen möglich – ${m[1]} stellt sich ${h} mitten auf dem Weg entgegen${m[2] ? `. Gekämpft wird an ${m[2]}` : ""}!`,
      (h, m) => `${h} zieht die Flipperfinger warm: ${m[1]} will es wissen${m[2] ? ` – an ${m[2]}` : ""}.`,
    ],
  },
  {
    re: /^Kampf gegen (.+?)(?: an (.+))?\.$/,
    title: "Kampf!",
    v: [
      (h, m) => `${m[1]} stellt sich ${h} in den Weg${m[2] ? ` – an ${m[2]} wird es entschieden` : ""}. Die Kugel liegt bereit …`,
      (h, m) => `${h} krempelt die Ärmel hoch. Gegner: ${m[1]}${m[2] ? `, Schauplatz: ${m[2]}` : ""}. Möge der bessere Score gewinnen!`,
      (h, m) => `Stille. Dann ein Brüllen – ${m[1]} greift an! ${h} tritt${m[2] ? ` an ${m[2]}` : ""} zum Duell an.`,
    ],
  },
  {
    re: /^(.+) murmelt einen Zauber … (.+)! \((.+)\)$/,
    title: "Ein Zauber!",
    v: [
      (_h, m) => `${m[1]} hebt die Hände und murmelt dunkle Worte … ${m[2]}! (${m[3]})`,
      (h, m) => `Die Luft flimmert. ${m[1]} belegt ${h} mit ${m[2]}! (${m[3]})`,
    ],
  },
  {
    re: /^Sieg gegen (.+?)! (.+)$/,
    title: "Sieg!",
    big: true,
    v: [
      (h, m) => `Ein letzter Schuss in die Rampe – ${m[1]} geht zu Boden! ${h} reckt die Faust in die Luft. 🏆 ${m[2]}`,
      (h, m) => `Was für ein Spiel! ${h} lässt ${m[1]} keine Chance. 🏆 ${m[2]}`,
      (h, m) => `${m[1]} taumelt, wankt – und fällt. Sieg für ${h}! 🏆 ${m[2]}`,
    ],
  },
  {
    re: /^Unterwegs gesiegt gegen (.+?)! (.+)$/,
    title: "Sieg unterwegs!",
    big: true,
    v: [
      (h, m) => `Kurzer Prozess: ${h} schlägt ${m[1]} in die Flucht und zieht weiter. 🏆 ${m[2]}`,
      (h, m) => `${m[1]} hat sich mit der falschen Person angelegt – ${h} gewinnt! 🏆 ${m[2]}`,
    ],
  },
  {
    re: /^Niederlage gegen (.+?)\. Noch 1 ❤️\.(.*)$/,
    title: "Niederlage …",
    big: true,
    v: [
      (h, m) => `${m[1]} war stärker. ${h} schleppt sich davon – nur noch ein einziges Herz schlägt. Jetzt bloß vorsichtig sein!${m[2] ? " " + m[2].trim() : ""}`,
      (h, m) => `Autsch. ${h} verliert gegen ${m[1]} und hat nur noch 1 ❤️. Ein Heiltrank wäre jetzt Gold wert …${m[2] ? " " + m[2].trim() : ""}`,
    ],
  },
  {
    re: /^Niederlage gegen (.+?)\. Noch (\d+) ❤️\.(.*)$/,
    title: "Niederlage",
    big: true,
    v: [
      (h, m) => `${m[1]} war diesmal stärker. ${h} rappelt sich auf – noch ${m[2]} ❤️.${m[3] ? " " + m[3].trim() : ""}`,
      (h, m) => `Die Kugel rauscht durch die Mitte … ${m[1]} gewinnt. ${h} hat noch ${m[2]} ❤️.${m[3] ? " " + m[3].trim() : ""}`,
      (h, m) => `Knapp daneben ist auch vorbei: ${h} verliert gegen ${m[1]}. Noch ${m[2]} ❤️.${m[3] ? " " + m[3].trim() : ""}`,
    ],
  },
  {
    re: /^Unterwegs verloren gegen (.+?)\. Noch (\d+) ❤️\.(.*)$/,
    title: "Niederlage unterwegs",
    big: true,
    v: [(h, m) => `${m[1]} erwischt ${h} auf dem falschen Fuß. Noch ${m[2]} ❤️.${m[3] ? " " + m[3].trim() : ""}`],
  },
  {
    re: /^Game Over(?: unterwegs)? gegen (.+?)\. Zurück in (.+?)(?: – (.+))?\.$/,
    title: "Game Over",
    big: true,
    v: [
      (h, m) => `Schwarz vor Augen … ${m[1]} hat ${h} besiegt. ${h} erwacht wieder in ${m[2]}.${facts(m[3])}`,
      (h, m) => `TILT. Das war zu viel – ${h} fällt gegen ${m[1]}. Zurück zum Anfang: ${m[2]}.${facts(m[3])}`,
    ],
  },
  {
    re: /^Game Over in (.+?)\. Zurück in (.+?)\.$/,
    title: "Game Over",
    big: true,
    v: [(h, m) => `In den Gängen von ${m[1]} wird es dunkel um ${h} … Erwacht wieder in ${m[2]}.`],
  },
  {
    re: /^(.+) bezwungen – der Endboss ist besiegt!$/,
    title: "Endboss besiegt!",
    big: true,
    v: [
      (h, m) => `Jubel hallt durch das Land: ${m[1]} ist bezwungen! ${h} hat den Endboss besiegt. 🎉`,
      (h, m) => `Die Glocken läuten, Konfetti regnet: ${h} hat ${m[1]} bezwungen! Wer mag, kann sich noch in Ruhe umsehen.`,
    ],
  },
  {
    re: /^Heimweh-Portal: von (.+?) zurück nach (.+?)\.$/,
    title: "Heimweh-Portal",
    v: [
      (h, m) => `Ein Wirbel aus Licht – und ${h} steht wieder in ${m[2]}. ${m[1]} ist plötzlich ganz weit weg.`,
      (h, m) => `${h} tritt ins Portal. Ein Ziehen im Bauch, ein Funkeln – schon riecht es nach ${m[2]}.`,
    ],
  },
  {
    re: /^Kapitel abgeschlossen\.$/,
    title: "Kapitel abgeschlossen",
    big: true,
    v: [
      (h) => `${h} rollt die Karte zusammen. Dieses Kapitel ist geschrieben – auf zu neuen Abenteuern! 🏁`,
      (h) => `Ein letzter Blick zurück, dann klappt ${h} das Buch zu. Das Kapitel ist geschafft. 🏁`,
    ],
  },
  {
    re: /^(.+) bezwungen – das Kapitel ist geschafft!$/,
    title: "Kapitel geschafft!",
    big: true,
    v: [
      (h, m) => `Jubel hallt durch das Land: ${m[1]} ist bezwungen! ${h} hat das Kapitel geschafft. 🎉`,
      (h, m) => `Die Glocken läuten, Konfetti regnet: ${h} hat ${m[1]} bezwungen! Dieses Kapitel ist geschrieben. 🎉`,
    ],
  },
  {
    re: /^Zeitschleife! /,
    title: "Zeitschleife",
    v: [
      (h) => `Die Sanduhr dreht sich rückwärts … Der Kampf ist ungeschehen. ${h} bekommt eine zweite Chance!`,
      (h) => `Ein Flimmern, ein Déjà-vu – ${h} steht wieder vor dem Kampf, als wäre nichts geschehen.`,
    ],
  },

  // ── Herausforderung / Auftrag ────────────────────────────────────────────
  {
    re: /^Herausforderung von (.+?)(?: an (.+))?\.$/,
    title: "Herausforderung!",
    v: [
      (h, m) => `${m[1]} mustert ${h}: „Zeig mal, was du kannst!“${m[2] ? ` Schauplatz: ${m[2]}.` : ""}`,
      (h, m) => `${h} nimmt die Herausforderung von ${m[1]} an${m[2] ? ` – an ${m[2]}` : ""}. Die Leute bleiben stehen und schauen zu.`,
    ],
  },
  {
    re: /^(.+) geschafft! (.+)$/,
    title: "Herausforderung geschafft!",
    big: true,
    v: [
      (h, m) => `${m[1]} staunt nicht schlecht: ${h} hat es geschafft! ${m[2]}`,
      (h, m) => `Applaus! ${h} besteht die Herausforderung von ${m[1]}. ${m[2]}`,
    ],
  },
  {
    re: /^(.+): „Schade – vielleicht beim nächsten Mal\.“(.*)$/,
    title: "Nicht geschafft",
    v: [(h, m) => `${m[1]} klopft ${h} auf die Schulter: „Schade – vielleicht beim nächsten Mal.“${m[2] ? " " + m[2].trim() : ""}`],
  },
  {
    re: /^Auftrag angenommen: (.+)\.$/,
    title: "Neuer Auftrag",
    v: [(h, m) => `${h} reißt einen Zettel vom Anschlagbrett: „${m[1]}“. Das klingt machbar!`],
  },
  {
    re: /^Auftrag erledigt: (.+?) – (.+)$/,
    title: "Auftrag erfüllt!",
    big: true,
    v: [(h, m) => `Der Auftraggeber zählt die Münzen ab: „${m[1]}“ – erledigt! ${h} kassiert ${m[2]}.`],
  },
  {
    re: /^Auftrag: (.+) – (\d+)\/(\d+) ✅ erfüllt!/,
    title: "Auftrag erfüllt!",
    big: true,
    v: [(h, m) => `Geschafft: „${m[1]}“ (${m[2]}/${m[3]}). ${h} kann die Belohnung am Anschlagbrett abholen!`],
  },
  {
    re: /^Auftrag: (.+) – (\d+)\/(\d+)$/,
    title: "Auftrag",
    v: [(h, m) => `Ein Schritt weiter: „${m[1]}“ – ${m[2]} von ${m[3]}.`],
  },
  {
    re: /^Auftrag aufgegeben: (.+)\.$/,
    title: "Auftrag aufgegeben",
    v: [(h, m) => `${h} hängt den Zettel „${m[1]}“ zurück ans Brett. Nicht jeder Auftrag ist es wert.`],
  },

  // ── Einkaufen / Zauber / Tränke ──────────────────────────────────────────
  {
    re: /^Zauber gelernt: (.+) \((.+)\)\.$/,
    title: "Neuer Zauber",
    v: [
      (h, m) => `Stundenlang brütet ${h} über alten Schriftrollen – dann sitzt er: ${m[1]}! (${m[2]})`,
      (h, m) => `Ein Funke, ein Knistern – ${h} beherrscht jetzt ${m[1]}. (${m[2]})`,
    ],
  },
  {
    re: /^Lichtzauber: (.+) aufgedeckt\.$/,
    title: "Licht!",
    v: [(h, m) => `${h} hebt die Hand, ein helles Licht vertreibt den Nebel: ${m[1]} wird sichtbar.`],
  },
  {
    re: /^Heiltrank getrunken: (.+)\.$/,
    title: "Heiltrank",
    v: [(h, m) => `Gluck, gluck – der Heiltrank schmeckt nach Kirsche und Hoffnung. ${h}: ${m[1]}.`],
  },
  {
    re: /^(.+) gekauft \((.+?)\)(.*)\.$/,
    title: "Einkauf",
    v: [
      (h, m) => `${h} legt die Münzen auf den Tresen und nimmt ${m[1]} mit. (${m[2]}${m[3] ? m[3] : ""})`,
      (h, m) => `Der Händler wickelt ${m[1]} sorgfältig ein. ${h} ist zufrieden. (${m[2]}${m[3] ? m[3] : ""})`,
    ],
  },

  // ── Ortskarten (Räume) ──────────────────────────────────────────────────
  {
    re: /^Du betrittst (.+)\.$/,
    title: (m) => m[1],
    v: [
      (h, m) => `Knarrend öffnet sich das Tor. ${h} betritt ${m[1]} – drinnen ist es kalt und still.`,
      (h, m) => `Fackeln flackern an den Wänden, als ${h} ${m[1]} betritt.`,
    ],
  },
  {
    re: /^(.+) verlassen\.$/,
    title: (m) => m[1],
    v: [(h, m) => `${h} tritt aus ${m[1]} hinaus ins Tageslicht und atmet tief durch.`],
  },
  {
    re: /^(.+) betreten\.$/,
    title: (m) => m[1],
    v: [(h, m) => `Vorsichtig schiebt ${h} die Tür auf: ${m[1]}.`, (h, m) => `Schritt für Schritt tastet sich ${h} in ${m[1]} vor.`],
  },
];

/** Erzähltext zu einer Tagebuch-Zeile */
export function narrate(e: AdvLogEntry, heroName: string): Narration {
  const h = (heroName || "").trim() || "Der Held";
  const text = String(e.text ?? "").trim();
  for (const r of RULES) {
    const m = text.match(r.re);
    if (!m) continue;
    const fn = r.v[hash(`${e.at}|${text}`) % r.v.length];
    return {
      title: typeof r.title === "function" ? r.title(m) : r.title,
      story: fn(h, m).replace(/\s+/g, " ").trim(),
      big: !!r.big,
    };
  }
  return { title: "", story: text, big: false };
}

/** ⭐ Stufenaufstieg (steht nicht im Tagebuch, kommt aus der Erfahrung) */
export function narrateLevelUp(heroName: string, level: number, seed: string): Narration {
  const h = (heroName || "").trim() || "Der Held";
  const v = [
    `Ein goldenes Leuchten umgibt ${h}: Stufe ${level} erreicht! ⭐`,
    `${h} fühlt sich stärker, schneller, flipperfester – Stufe ${level}! ⭐`,
    `Die Barden werden davon singen: ${h} steigt auf Stufe ${level}! ⭐`,
  ];
  return { title: "Stufenaufstieg!", story: v[hash(seed) % v.length], big: true };
}
