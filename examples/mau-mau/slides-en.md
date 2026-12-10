---
theme: default
layout: default
title: Mau-Mau – The Rules
name: intro
fonts:
  provider: none
transition: none
---

<div class="hero-grid">
  <div style="display: flex; flex-direction: column; gap: 14px;">
    <div style="display: flex; gap: 8px; flex-wrap: wrap;">
      <span class="step-pill">Ages 4+</span>
      <span class="step-pill sky">2 to 5 Players</span>
    </div>
    <h1 id="hero-title" style="font-size: 3.5rem !important; margin: 0 !important; color: #d92d3a !important;">Mau-Mau!</h1>
    <div style="font-size: 1.45rem; font-weight: 800; color: #2b2338; line-height: 1.25;">
      The fun card game with classic cards
    </div>
    <div style="font-size: 1.05rem; color: #5c516d; line-height: 1.4;">
      The first player to play all their cards wins!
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
        <div class="pcard-corner"><span>J</span><span>♠</span></div>
        <div class="pcard-center">♠</div>
        <div class="pcard-corner pcard-corner-bottom"><span>J</span><span>♠</span></div>
      </div>
      <div class="pcard sm black">
        <div class="pcard-corner"><span>A</span><span>♣</span></div>
        <div class="pcard-center">♣</div>
        <div class="pcard-corner pcard-corner-bottom"><span>A</span><span>♣</span></div>
      </div>
    </div>
  </div>
  <div class="illus-frame" style="height: 390px;">
    <img src="/images/hero-maumau.png" alt="Animals playing Mau-Mau" />
  </div>
</div>

---
name: setup-cards
---

<div class="slide-header">
  <span class="step-pill">Setup</span>
  <h1 style="margin: 0 !important;">The Cards and Getting Started</h1>
</div>

<div id="suits-box" class="suits-row">
  <div class="suit-chip red">
    <span class="suit-icon">♥</span>
    <span>Hearts</span>
  </div>
  <div class="suit-chip red">
    <span class="suit-icon">♦</span>
    <span>Diamonds</span>
  </div>
  <div class="suit-chip black">
    <span class="suit-icon">♠</span>
    <span>Spades</span>
  </div>
  <div class="suit-chip black">
    <span class="suit-icon">♣</span>
    <span>Clubs</span>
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
    <div class="setup-title">5 Cards per Player</div>
    <div class="setup-desc">Everyone keeps their cards hidden in their hand.</div>
  </div>
  <div class="setup-box" style="background: #f0f9ff; border-color: #7dd3fc;">
    <div style="display: flex; align-items: center; justify-content: center; height: 92px;">
      <div class="pcard-back">★</div>
    </div>
    <div class="setup-title">Draw Pile</div>
    <div class="setup-desc">The rest go face down in the middle.</div>
  </div>
  <div class="setup-box" style="background: #ecfdf5; border-color: #6ee7b7;">
    <div style="display: flex; align-items: center; justify-content: center; height: 92px;">
      <div class="pcard sm red">
        <div class="pcard-corner"><span>9</span><span>♥</span></div>
        <div class="pcard-center">♥</div>
        <div class="pcard-corner pcard-corner-bottom"><span>9</span><span>♥</span></div>
      </div>
    </div>
    <div class="setup-title">1 Face-Up Card</div>
    <div class="setup-desc">This card starts the game!</div>
  </div>
</div>

<div v-click="2" id="turn-order" style="margin-top: 12px; max-width: 80%; display: grid; grid-template-columns: 1fr 1.15fr; gap: 14px;">
  <div class="story-panel yellow" style="padding: 10px 16px; display: flex; align-items: center; gap: 12px;">
    <div style="width: 38px; height: 38px; border-radius: 50%; background: #fde68a; color: #92400e; display: flex; align-items: center; justify-content: center; font-size: 1.35rem; font-weight: 900; flex-shrink: 0;">★</div>
    <div>
      <div style="font-size: 1rem; font-weight: 800; color: #92400e;">Who goes first?</div>
      <div style="font-size: 0.9rem; font-weight: 600; color: #5c516d;">The youngest player starts!</div>
    </div>
  </div>
  <div class="story-panel lavender" style="padding: 10px 16px; display: flex; align-items: center; gap: 12px;">
    <div style="width: 38px; height: 38px; border-radius: 50%; background: #ddd6fe; color: #5b21b6; display: flex; align-items: center; justify-content: center; font-size: 1.5rem; font-weight: 900; flex-shrink: 0;">↻</div>
    <div>
      <div style="font-size: 1rem; font-weight: 800; color: #5b21b6;">Play clockwise!</div>
      <div style="font-size: 0.9rem; font-weight: 600; color: #5c516d;">Turns always move around in order.</div>
    </div>
  </div>
</div>

---
name: basic-rule
---

<div class="slide-header">
  <span class="step-pill mint">Basic Rule</span>
  <h1 style="margin: 0 !important;">Match the Suit or Match the Number!</h1>
</div>

<div class="match-grid">
  <div v-click="1" id="match-suit" class="story-panel mint match-box">
    <div class="match-label" style="color: #15803d;">Same Suit!</div>
    <div class="pcard md red">
      <div class="pcard-corner"><span>K</span><span>♥</span></div>
      <div class="pcard-center">♥</div>
      <div class="pcard-corner pcard-corner-bottom"><span>K</span><span>♥</span></div>
    </div>
    <div class="match-sub">Hearts match Hearts</div>
  </div>
  <div id="center-card" class="story-panel yellow match-box">
    <div class="match-label" style="color: #92400e;">Card in the Middle</div>
    <div class="pcard md red">
      <div class="pcard-corner"><span>9</span><span>♥</span></div>
      <div class="pcard-center">♥</div>
      <div class="pcard-corner pcard-corner-bottom"><span>9</span><span>♥</span></div>
    </div>
    <div class="match-sub">Nine of Hearts</div>
  </div>
  <div v-click="2" id="match-number" class="story-panel sky match-box">
    <div class="match-label" style="color: #0369a1;">Same Number!</div>
    <div class="pcard md black">
      <div class="pcard-corner"><span>9</span><span>♠</span></div>
      <div class="pcard-center">♠</div>
      <div class="pcard-corner pcard-corner-bottom"><span>9</span><span>♠</span></div>
    </div>
    <div class="match-sub">Nine matches Nine</div>
  </div>
</div>

<div v-click="3" style="margin-top: 14px; display: grid; grid-template-columns: 1fr 188px; gap: 16px; align-items: center;">
  <div id="draw-rule" class="story-panel coral" style="display: flex; align-items: center; gap: 16px; padding: 14px 20px;">
    <div class="pcard-back xs">★</div>
    <div>
      <div style="font-size: 1.15rem; font-weight: 800; color: #9f1239;">No matching card?</div>
      <div style="font-size: 0.98rem; font-weight: 600; color: #5c516d;">Just draw 1 card from the draw pile!</div>
    </div>
  </div>
  <div id="draw-illus" class="illus-frame" style="height: 118px; padding: 6px; border-radius: 18px;">
    <img src="/images/draw-card.png" alt="Bunny drawing a card from the pile" style="border-radius: 13px;" />
  </div>
</div>

---
name: magic-seven
---

<div class="slide-header">
  <span class="step-pill coral">Magic Card 1</span>
  <h1 style="margin: 0 !important;">The Seven: Draw Two Cards!</h1>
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
        <div style="font-size: 1.35rem; font-weight: 900; color: #be123c;">Draw +2 Cards!</div>
        <div style="font-size: 1rem; color: #5c516d; margin-top: 4px; line-height: 1.35;">
          Play a 7, and the next player has to draw two cards!
        </div>
      </div>
    </div>
    <div v-click="2" id="seven-tip" class="story-panel yellow">
      <div style="font-size: 1.12rem; font-weight: 800; color: #92400e;">Super Trick: Another 7!</div>
      <div style="font-size: 0.96rem; color: #5c516d; margin-top: 4px; line-height: 1.35;">
        Got a 7 yourself? Play it on top! Then the next player must draw 4 cards.
      </div>
    </div>
  </div>
  <div class="illus-frame" style="height: 256px;">
    <img src="/images/rule-seven.png" alt="Cat drawing two cards" />
  </div>
</div>

---
name: magic-eight
---

<div class="slide-header">
  <span class="step-pill sky">Magic Card 2</span>
  <h1 style="margin: 0 !important;">The Eight: Skip a Turn!</h1>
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
      <div style="font-size: 1.4rem; font-weight: 900; color: #0369a1;">Time for a Little Break!</div>
      <div style="font-size: 1.05rem; color: #5c516d; margin-top: 6px; line-height: 1.4;">
        When an 8 is played, the next player skips their turn and sits one round out.
      </div>
    </div>
    <div v-click="2" id="eight-next" class="story-panel mint">
      <div style="font-size: 1.12rem; font-weight: 800; color: #15803d;">Keep Going!</div>
      <div style="font-size: 0.98rem; color: #5c516d; margin-top: 4px; line-height: 1.35;">
        Play jumps straight on to the player after them!
      </div>
    </div>
  </div>
  <div class="illus-frame" style="height: 256px;">
    <img src="/images/rule-eight.png" alt="Owl taking a little break" />
  </div>
</div>

---
name: magic-jack
---

<div class="slide-header">
  <span class="step-pill lavender">Magic Card 3</span>
  <h1 style="margin: 0 !important;">The Jack: Pick Any Suit!</h1>
</div>

<div class="rule-grid">
  <div id="card-jack" style="display: flex; justify-content: center;">
    <div class="pcard lg black">
      <div class="pcard-corner"><span>J</span><span>♠</span></div>
      <div class="pcard-center">
        <span>J</span>
        <span style="font-size: 1.95rem; margin-top: 2px;">♠</span>
        <span class="pcard-badge">Jack</span>
      </div>
      <div class="pcard-corner pcard-corner-bottom"><span>J</span><span>♠</span></div>
    </div>
  </div>
  <div style="display: flex; flex-direction: column; gap: 14px;">
    <div v-click="1" id="jack-wishes" class="story-panel lavender">
      <div style="font-size: 1.25rem; font-weight: 900; color: #5b21b6;">Choose the next suit!</div>
      <div class="mini-suits">
        <div id="suit-hearts" class="mini-suit-btn red">♥ Hearts</div>
        <div id="suit-diamonds" class="mini-suit-btn red">♦ Diamonds</div>
        <div id="suit-spades" class="mini-suit-btn black">♠ Spades</div>
        <div id="suit-clubs" class="mini-suit-btn black">♣ Clubs</div>
      </div>
    </div>
    <div v-click="2" id="jack-rule" class="story-panel coral" style="padding: 12px 16px;">
      <div style="font-size: 1.05rem; font-weight: 800; color: #9f1239;">When can I play a Jack?</div>
      <div style="display: flex; flex-direction: column; gap: 5px; margin-top: 6px; font-size: 0.92rem; color: #2b2338; line-height: 1.3;">
        <div><strong style="color: #15803d;">✓ Always:</strong> On any normal card – any suit or any number!</div>
        <div><strong style="color: #be123c;">✗ Never:</strong> Never Jack on Jack (and not on a 7 when drawing).</div>
      </div>
    </div>
  </div>
  <div class="illus-frame" style="height: 256px;">
    <img src="/images/rule-jack.png" alt="Fox conjuring a suit" />
  </div>
</div>

---
name: call-maumau
---

<div class="slide-header">
  <span class="step-pill">Finale</span>
  <h1 style="margin: 0 !important;">Don't Forget to Call Out!</h1>
</div>

<div class="win-grid">
  <div style="display: flex; flex-direction: column; gap: 18px;">
    <div id="call-mau" class="story-panel yellow">
      <div style="display: flex; align-items: center; justify-content: space-between;">
        <span class="shout-word" style="color: #b45309;">“MAU!”</span>
        <span class="step-pill">1 Card Left!</span>
      </div>
      <div style="font-size: 1rem; color: #5c516d; margin-top: 8px; line-height: 1.4;">
        When you play your second-to-last card, shout <strong>Mau!</strong> Forget, and you must draw a card.
      </div>
    </div>
    <div v-click="1" id="call-maumau" class="story-panel mint">
      <div style="display: flex; align-items: center; justify-content: space-between;">
        <span class="shout-word" style="color: #15803d;">“MAU-MAU!”</span>
        <span class="step-pill mint">0 Cards!</span>
      </div>
      <div style="font-size: 1rem; color: #5c516d; margin-top: 8px; line-height: 1.4;">
        On your very last card, shout <strong>Mau-Mau!</strong> – Hooray, you've won the game!
      </div>
    </div>
  </div>
  <div class="illus-frame" style="height: 340px;">
    <img src="/images/win-celebration.png" alt="Animals celebrating a win" />
  </div>
</div>

---
name: recap
---

<div class="slide-header">
  <span class="step-pill mint">Ready to Play?</span>
  <h1 style="margin: 0 !important;">Your Mau-Mau Rules at a Glance</h1>
</div>

<div class="recap-grid">
  <div id="recap-match" class="story-panel yellow recap-tile">
    <div class="pcard sm red">
      <div class="pcard-corner"><span>9</span><span>♥</span></div>
      <div class="pcard-center">♥</div>
      <div class="pcard-corner pcard-corner-bottom"><span>9</span><span>♥</span></div>
    </div>
    <div class="recap-title">Suit / Number</div>
    <div class="recap-text">Play a matching card – or draw 1.</div>
  </div>
  <div id="recap-seven" class="story-panel coral recap-tile">
    <div class="pcard sm red">
      <div class="pcard-corner"><span>7</span><span>♥</span></div>
      <div class="pcard-center">♥</div>
      <div class="pcard-corner pcard-corner-bottom"><span>7</span><span>♥</span></div>
    </div>
    <div class="recap-title">The 7</div>
    <div class="recap-text">Next player draws 2 cards!</div>
  </div>
  <div id="recap-eight" class="story-panel sky recap-tile">
    <div class="pcard sm red">
      <div class="pcard-corner"><span>8</span><span>♦</span></div>
      <div class="pcard-center">♦</div>
      <div class="pcard-corner pcard-corner-bottom"><span>8</span><span>♦</span></div>
    </div>
    <div class="recap-title">The 8</div>
    <div class="recap-text">Next player skips a turn!</div>
  </div>
  <div id="recap-jack" class="story-panel lavender recap-tile">
    <div class="pcard sm black">
      <div class="pcard-corner"><span>J</span><span>♠</span></div>
      <div class="pcard-center">♠</div>
      <div class="pcard-corner pcard-corner-bottom"><span>J</span><span>♠</span></div>
    </div>
    <div class="recap-title">The Jack</div>
    <div class="recap-text">Pick any suit you like!</div>
  </div>
</div>

<div v-click="1" id="recap-call" class="story-panel mint" style="margin-top: 18px; max-width: 76%; padding: 14px 22px; display: flex; align-items: center; justify-content: space-between;">
  <div style="font-size: 1.18rem; font-weight: 900; color: #14532d;">
    1 Card = “Mau!” · 0 Cards = “Mau-Mau!”
  </div>
  <div style="font-size: 1.05rem; font-weight: 800; color: #15803d;">
    Have fun playing!
  </div>
</div>
