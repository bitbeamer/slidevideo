---
theme: default
layout: default
title: Mau-Mau – Die Spielregeln
name: intro
fonts:
  provider: none
transition: none
---

<div class="hero-grid">
  <div style="display: flex; flex-direction: column; gap: 14px;">
    <div style="display: flex; gap: 8px; flex-wrap: wrap;">
      <span class="step-pill">Ab 4 Jahren</span>
      <span class="step-pill sky">2 bis 5 Spieler</span>
    </div>
    <h1 id="hero-title" style="font-size: 3.5rem !important; margin: 0 !important; color: #d92d3a !important;">Mau-Mau!</h1>
    <div style="font-size: 1.45rem; font-weight: 800; color: #2b2338; line-height: 1.25;">
      Das lustige Kartenspiel mit klassischen Karten
    </div>
    <div style="font-size: 1.05rem; color: #5c516d; line-height: 1.4;">
      Wer als Erstes alle Karten loswird, gewinnt!
    </div>
    <div id="hero-cards" style="display: flex; gap: 10px; margin-top: 6px; width: fit-content;">
      <div class="pcard sm red">
        <div class="pcard-corner"><span>7</span><span>♥</span></div>
        <div class="pcard-center">♥</div>
        <div class="pcard-corner pcard-corner-bottom"><span>7</span><span>♥</span></div>
      </div>
      <div class="pcard sm red">
        <div class="pcard-corner"><span>8</span><span>♦</span></div>
        <div class="pcard-center">♦</div>
        <div class="pcard-corner pcard-corner-bottom"><span>8</span><span>♦</span></div>
      </div>
      <div class="pcard sm black">
        <div class="pcard-corner"><span>B</span><span>♠</span></div>
        <div class="pcard-center">♠</div>
        <div class="pcard-corner pcard-corner-bottom"><span>B</span><span>♠</span></div>
      </div>
      <div class="pcard sm black">
        <div class="pcard-corner"><span>A</span><span>♣</span></div>
        <div class="pcard-center">♣</div>
        <div class="pcard-corner pcard-corner-bottom"><span>A</span><span>♣</span></div>
      </div>
    </div>
  </div>
  <div class="illus-frame" style="height: 390px;">
    <img src="/images/hero-maumau.png" alt="Tiere spielen Mau-Mau" />
  </div>
</div>

---
name: setup-cards
---

<div class="slide-header">
  <span class="step-pill">Start</span>
  <h1 style="margin: 0 !important;">Die Karten und der Spielstart</h1>
</div>

<div id="suits-box" class="suits-row">
  <div class="suit-chip red">
    <span class="suit-icon">♥</span>
    <span>Herz</span>
  </div>
  <div class="suit-chip red">
    <span class="suit-icon">♦</span>
    <span>Karo</span>
  </div>
  <div class="suit-chip black">
    <span class="suit-icon">♠</span>
    <span>Pik</span>
  </div>
  <div class="suit-chip black">
    <span class="suit-icon">♣</span>
    <span>Kreuz</span>
  </div>
</div>

<div v-click="1" id="table-setup" class="setup-row">
  <div class="setup-box" style="background: #fffbeb; border-color: #fcd34d;">
    <div style="display: flex; gap: 6px; align-items: center; height: 92px;">
      <div class="pcard-back xs">★</div>
      <div class="pcard-back xs">★</div>
      <div class="pcard-back xs">★</div>
      <div class="pcard-back xs">★</div>
      <div class="pcard-back xs">★</div>
    </div>
    <div class="setup-title">5 Karten pro Spieler</div>
    <div class="setup-desc">Jeder hält seine Karten geheim auf der Hand.</div>
  </div>
  <div class="setup-box" style="background: #f0f9ff; border-color: #7dd3fc;">
    <div style="display: flex; align-items: center; justify-content: center; height: 92px;">
      <div class="pcard-back">★</div>
    </div>
    <div class="setup-title">Nachziehstapel</div>
    <div class="setup-desc">Der Rest liegt verdeckt in der Mitte.</div>
  </div>
  <div class="setup-box" style="background: #ecfdf5; border-color: #6ee7b7;">
    <div style="display: flex; align-items: center; justify-content: center; height: 92px;">
      <div class="pcard sm red">
        <div class="pcard-corner"><span>9</span><span>♥</span></div>
        <div class="pcard-center">♥</div>
        <div class="pcard-corner pcard-corner-bottom"><span>9</span><span>♥</span></div>
      </div>
    </div>
    <div class="setup-title">1 offene Karte</div>
    <div class="setup-desc">Sie zeigt, womit das Spiel startet!</div>
  </div>
</div>

<div v-click="2" id="turn-order" style="margin-top: 12px; max-width: 80%; display: grid; grid-template-columns: 1fr 1.15fr; gap: 14px;">
  <div class="story-panel yellow" style="padding: 10px 16px; display: flex; align-items: center; gap: 12px;">
    <div style="width: 38px; height: 38px; border-radius: 50%; background: #fde68a; color: #92400e; display: flex; align-items: center; justify-content: center; font-size: 1.35rem; font-weight: 900; flex-shrink: 0;">★</div>
    <div>
      <div style="font-size: 1rem; font-weight: 800; color: #92400e;">Wer fängt an?</div>
      <div style="font-size: 0.9rem; font-weight: 600; color: #5c516d;">Der jüngste Spieler beginnt!</div>
    </div>
  </div>
  <div class="story-panel lavender" style="padding: 10px 16px; display: flex; align-items: center; gap: 12px;">
    <div style="width: 38px; height: 38px; border-radius: 50%; background: #ddd6fe; color: #5b21b6; display: flex; align-items: center; justify-content: center; font-size: 1.5rem; font-weight: 900; flex-shrink: 0;">↻</div>
    <div>
      <div style="font-size: 1rem; font-weight: 800; color: #5b21b6;">Im Uhrzeigersinn!</div>
      <div style="font-size: 0.9rem; font-weight: 600; color: #5c516d;">Es geht immer reihum weiter.</div>
    </div>
  </div>
</div>

---
name: basic-rule
---

<div class="slide-header">
  <span class="step-pill mint">Grundregel</span>
  <h1 style="margin: 0 !important;">Gleiche Farbe oder gleiche Zahl!</h1>
</div>

<div class="match-grid">
  <div v-click="1" id="match-suit" class="story-panel mint match-box">
    <div class="match-label" style="color: #15803d;">Gleiche Farbe!</div>
    <div class="pcard md red">
      <div class="pcard-corner"><span>K</span><span>♥</span></div>
      <div class="pcard-center">♥</div>
      <div class="pcard-corner pcard-corner-bottom"><span>K</span><span>♥</span></div>
    </div>
    <div class="match-sub">Herz passt auf Herz</div>
  </div>
  <div id="center-card" class="story-panel yellow match-box">
    <div class="match-label" style="color: #92400e;">Liegt in der Mitte</div>
    <div class="pcard md red">
      <div class="pcard-corner"><span>9</span><span>♥</span></div>
      <div class="pcard-center">♥</div>
      <div class="pcard-corner pcard-corner-bottom"><span>9</span><span>♥</span></div>
    </div>
    <div class="match-sub">Herz Neun</div>
  </div>
  <div v-click="2" id="match-number" class="story-panel sky match-box">
    <div class="match-label" style="color: #0369a1;">Gleiche Zahl!</div>
    <div class="pcard md black">
      <div class="pcard-corner"><span>9</span><span>♠</span></div>
      <div class="pcard-center">♠</div>
      <div class="pcard-corner pcard-corner-bottom"><span>9</span><span>♠</span></div>
    </div>
    <div class="match-sub">Neun passt auf Neun</div>
  </div>
</div>

<div v-click="3" style="margin-top: 14px; display: grid; grid-template-columns: 1fr 188px; gap: 16px; align-items: center;">
  <div id="draw-rule" class="story-panel coral" style="display: flex; align-items: center; gap: 16px; padding: 14px 20px;">
    <div class="pcard-back xs">★</div>
    <div>
      <div style="font-size: 1.15rem; font-weight: 800; color: #9f1239;">Passt keine Karte?</div>
      <div style="font-size: 0.98rem; font-weight: 600; color: #5c516d;">Dann ziehst du einfach 1 Karte vom Stapel!</div>
    </div>
  </div>
  <div id="draw-illus" class="illus-frame" style="height: 118px; padding: 6px; border-radius: 18px;">
    <img src="/images/draw-card.png" alt="Hase zieht eine Karte vom Stapel" style="border-radius: 13px;" />
  </div>
</div>

---
name: magic-seven
---

<div class="slide-header">
  <span class="step-pill coral">Zauberkarte 1</span>
  <h1 style="margin: 0 !important;">Die Sieben: Zwei Karten ziehen!</h1>
</div>

<div class="rule-grid">
  <div id="card-seven" style="display: flex; justify-content: center;">
    <div class="pcard lg red">
      <div class="pcard-corner"><span>7</span><span>♥</span></div>
      <div class="pcard-center">
        <span>7</span>
        <span style="font-size: 2.1rem; margin-top: 2px;">♥</span>
      </div>
      <div class="pcard-corner pcard-corner-bottom"><span>7</span><span>♥</span></div>
    </div>
  </div>
  <div style="display: flex; flex-direction: column; gap: 16px;">
    <div v-click="1" id="seven-effect" class="story-panel coral" style="display: flex; align-items: center; gap: 16px;">
      <div style="display: flex; gap: 6px;">
        <div class="pcard-back xs">★</div>
        <div class="pcard-back xs">★</div>
      </div>
      <div>
        <div style="font-size: 1.35rem; font-weight: 900; color: #be123c;">+2 Karten ziehen!</div>
        <div style="font-size: 1rem; color: #5c516d; margin-top: 4px; line-height: 1.35;">
          Wer eine 7 spielt, lässt den nächsten Spieler zwei Karten ziehen!
        </div>
      </div>
    </div>
    <div v-click="2" id="seven-tip" class="story-panel yellow">
      <div style="font-size: 1.12rem; font-weight: 800; color: #92400e;">Super-Trick: Noch eine 7!</div>
      <div style="font-size: 0.96rem; color: #5c516d; margin-top: 4px; line-height: 1.35;">
        Hast du selbst eine 7? Leg sie drauf! Dann muss der nächste Spieler sogar 4 Karten ziehen.
      </div>
    </div>
  </div>
  <div class="illus-frame" style="height: 256px;">
    <img src="/images/rule-seven.png" alt="Katze zieht zwei Karten" />
  </div>
</div>

---
name: magic-eight
---

<div class="slide-header">
  <span class="step-pill sky">Zauberkarte 2</span>
  <h1 style="margin: 0 !important;">Die Acht: Einmal aussetzen!</h1>
</div>

<div class="rule-grid">
  <div id="card-eight" style="display: flex; justify-content: center;">
    <div class="pcard lg red">
      <div class="pcard-corner"><span>8</span><span>♦</span></div>
      <div class="pcard-center">
        <span>8</span>
        <span style="font-size: 2.1rem; margin-top: 2px;">♦</span>
      </div>
      <div class="pcard-corner pcard-corner-bottom"><span>8</span><span>♦</span></div>
    </div>
  </div>
  <div style="display: flex; flex-direction: column; gap: 16px;">
    <div v-click="1" id="eight-effect" class="story-panel sky">
      <div style="font-size: 1.4rem; font-weight: 900; color: #0369a1;">Kleine Pause!</div>
      <div style="font-size: 1.05rem; color: #5c516d; margin-top: 6px; line-height: 1.4;">
        Bei einer 8 setzt der nächste Spieler einmal aus und schaut eine Runde zu.
      </div>
    </div>
    <div v-click="2" id="eight-next" class="story-panel mint">
      <div style="font-size: 1.12rem; font-weight: 800; color: #15803d;">Weiter geht's!</div>
      <div style="font-size: 0.98rem; color: #5c516d; margin-top: 4px; line-height: 1.35;">
        Der übernächste Spieler darf direkt weiterspielen!
      </div>
    </div>
  </div>
  <div class="illus-frame" style="height: 256px;">
    <img src="/images/rule-eight.png" alt="Eule macht eine kleine Pause" />
  </div>
</div>

---
name: magic-jack
---

<div class="slide-header">
  <span class="step-pill lavender">Zauberkarte 3</span>
  <h1 style="margin: 0 !important;">Der Bube: Wünsch dir eine Farbe!</h1>
</div>

<div class="rule-grid">
  <div id="card-jack" style="display: flex; justify-content: center;">
    <div class="pcard lg black">
      <div class="pcard-corner"><span>B</span><span>♠</span></div>
      <div class="pcard-center">
        <span>B</span>
        <span style="font-size: 1.95rem; margin-top: 2px;">♠</span>
        <span class="pcard-badge">Bube</span>
      </div>
      <div class="pcard-corner pcard-corner-bottom"><span>B</span><span>♠</span></div>
    </div>
  </div>
  <div style="display: flex; flex-direction: column; gap: 14px;">
    <div v-click="1" id="jack-wishes" class="story-panel lavender">
      <div style="font-size: 1.25rem; font-weight: 900; color: #5b21b6;">Du wünschst dir eine Farbe!</div>
      <div class="mini-suits">
        <div id="suit-herz" class="mini-suit-btn red">♥ Herz</div>
        <div id="suit-karo" class="mini-suit-btn red">♦ Karo</div>
        <div id="suit-pik" class="mini-suit-btn black">♠ Pik</div>
        <div id="suit-kreuz" class="mini-suit-btn black">♣ Kreuz</div>
      </div>
    </div>
    <div v-click="2" id="jack-rule" class="story-panel coral" style="padding: 12px 16px;">
      <div style="font-size: 1.05rem; font-weight: 800; color: #9f1239;">Wann darf ich den Buben legen?</div>
      <div style="display: flex; flex-direction: column; gap: 5px; margin-top: 6px; font-size: 0.92rem; color: #2b2338; line-height: 1.3;">
        <div><strong style="color: #15803d;">✓ Immer:</strong> Auf jede normale Karte – egal welche Farbe oder Zahl!</div>
        <div><strong style="color: #be123c;">✗ Nicht:</strong> Niemals Bube auf Bube (und nicht auf eine 7 beim Ziehen).</div>
      </div>
    </div>
  </div>
  <div class="illus-frame" style="height: 256px;">
    <img src="/images/rule-jack.png" alt="Fuchs zaubert eine Farbe" />
  </div>
</div>

---
name: call-maumau
---

<div class="slide-header">
  <span class="step-pill">Finale</span>
  <h1 style="margin: 0 !important;">Rufen nicht vergessen!</h1>
</div>

<div class="win-grid">
  <div style="display: flex; flex-direction: column; gap: 18px;">
    <div id="call-mau" class="story-panel yellow">
      <div style="display: flex; align-items: center; justify-content: space-between;">
        <span class="shout-word" style="color: #b45309;">„MAU!“</span>
        <span class="step-pill">Noch 1 Karte!</span>
      </div>
      <div style="font-size: 1rem; color: #5c516d; margin-top: 8px; line-height: 1.4;">
        Bei der vorletzten Karte laut <strong>Mau!</strong> rufen. Wer es vergisst, zieht eine Karte.
      </div>
    </div>
    <div v-click="1" id="call-maumau" class="story-panel mint">
      <div style="display: flex; align-items: center; justify-content: space-between;">
        <span class="shout-word" style="color: #15803d;">„MAU-MAU!“</span>
        <span class="step-pill mint">0 Karten!</span>
      </div>
      <div style="font-size: 1rem; color: #5c516d; margin-top: 8px; line-height: 1.4;">
        Bei der allerletzten Karte rufst du <strong>Mau-Mau!</strong> – Juhu, du hast gewonnen!
      </div>
    </div>
  </div>
  <div class="illus-frame" style="height: 340px;">
    <img src="/images/win-celebration.png" alt="Tiere jubeln beim Gewinnen" />
  </div>
</div>

---
name: recap
---

<div class="slide-header">
  <span class="step-pill mint">Alles gemerkt?</span>
  <h1 style="margin: 0 !important;">Deine Mau-Mau-Regeln auf einen Blick</h1>
</div>

<div class="recap-grid">
  <div id="recap-match" class="story-panel yellow recap-tile">
    <div class="pcard sm red">
      <div class="pcard-corner"><span>9</span><span>♥</span></div>
      <div class="pcard-center">♥</div>
      <div class="pcard-corner pcard-corner-bottom"><span>9</span><span>♥</span></div>
    </div>
    <div class="recap-title">Farbe / Zahl</div>
    <div class="recap-text">Passende Karte legen – sonst 1 ziehen.</div>
  </div>
  <div id="recap-seven" class="story-panel coral recap-tile">
    <div class="pcard sm red">
      <div class="pcard-corner"><span>7</span><span>♥</span></div>
      <div class="pcard-center">♥</div>
      <div class="pcard-corner pcard-corner-bottom"><span>7</span><span>♥</span></div>
    </div>
    <div class="recap-title">Die 7</div>
    <div class="recap-text">Nächster Spieler zieht 2 Karten!</div>
  </div>
  <div id="recap-eight" class="story-panel sky recap-tile">
    <div class="pcard sm red">
      <div class="pcard-corner"><span>8</span><span>♦</span></div>
      <div class="pcard-center">♦</div>
      <div class="pcard-corner pcard-corner-bottom"><span>8</span><span>♦</span></div>
    </div>
    <div class="recap-title">Die 8</div>
    <div class="recap-text">Nächster Spieler setzt einmal aus!</div>
  </div>
  <div id="recap-jack" class="story-panel lavender recap-tile">
    <div class="pcard sm black">
      <div class="pcard-corner"><span>B</span><span>♠</span></div>
      <div class="pcard-center">♠</div>
      <div class="pcard-corner pcard-corner-bottom"><span>B</span><span>♠</span></div>
    </div>
    <div class="recap-title">Der Bube</div>
    <div class="recap-text">Du darfst dir eine Farbe wünschen!</div>
  </div>
</div>

<div v-click="1" id="recap-call" class="story-panel mint" style="margin-top: 18px; max-width: 76%; padding: 14px 22px; display: flex; align-items: center; justify-content: space-between;">
  <div style="font-size: 1.18rem; font-weight: 900; color: #14532d;">
    1 Karte = „Mau!“ · 0 Karten = „Mau-Mau!“
  </div>
  <div style="font-size: 1.05rem; font-weight: 800; color: #15803d;">
    Viel Spaß beim Spielen!
  </div>
</div>
