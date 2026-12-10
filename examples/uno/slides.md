---
theme: ./theme
title: "UNO: Official Rules Walkthrough"
info: Official Uno rules, Draw-card stacking, and Wild Draw Four challenges.
name: overview
layout: cover
chapter: Overview and goal
players: 2 to 10 players
deckSize: 108 cards
goal: 500 points
transition: none
record: true
---

# Shed every card before the table does.

Match colors, numbers, and action symbols to empty your hand first. Collect points from every card trapped in your opponents' hands until one player reaches 500 points.

::visual::

<figure class="uno-art-frame">
  <img src="./assets/hero-tabletop.webp" alt="Four players holding fans of custom geometric color cards around a draw and discard pile on green felt." />
</figure>

<!--
Uno is a fast shedding card game for two to ten players. Your goal in each round is simple. Play every card from your hand before anyone else at the table. When you go out, you score points for all cards left in your opponents' hands, and the first player to reach 500 points wins the game.
-->

---
name: components
layout: cards
chapter: Components
clicks: 3
---

# Inside the 108-card deck

Four color suits pair with eight black Wild cards.

::grid::

<div class="deck-breakdown">
  <div class="deck-group">
    <div class="deck-cards-row">
      <PlayCard color="red" value="0" size="sm" />
      <PlayCard color="yellow" value="4" size="sm" />
      <PlayCard color="green" value="7" size="sm" />
      <PlayCard color="blue" value="9" size="sm" />
    </div>
    <h2>76 number cards</h2>
    <p>Each color has one <strong>0</strong> and two copies each of <strong>1 through 9</strong>.</p>
  </div>

  <div v-click="1" class="deck-group">
    <div class="deck-cards-row">
      <PlayCard color="red" value="skip" size="sm" />
      <PlayCard color="green" value="reverse" size="sm" />
      <PlayCard color="blue" value="draw2" size="sm" />
    </div>
    <h2>24 action cards</h2>
    <p>Each color includes two <strong>Skip</strong>, two <strong>Reverse</strong>, and two <strong>Draw Two</strong> cards.</p>
  </div>

  <div v-click="2" class="deck-group">
    <div class="deck-cards-row">
      <PlayCard color="wild" value="wild" size="sm" />
      <PlayCard color="wild" value="wild4" size="sm" />
    </div>
    <h2>8 wild cards</h2>
    <p>Four <strong>Wild</strong> cards and four <strong>Wild Draw Four</strong> cards change the active color.</p>
  </div>
</div>

::callout::

<div v-click="3">
  <RuleCallout tone="tip" label="Modern printings">
    <p>Recent 112-card boxes add 1 Swap Hands card and 3 customizable blank Wild cards. Remove them for classic 108-card play.</p>
  </RuleCallout>
</div>

<!--
Open the deck and count 108 classic cards across Red, Yellow, Green, and Blue. Seventy-six are number cards, with one zero and two copies of one through nine in every color. Twenty-four are colored action cards: Skip, Reverse, and Draw Two. Rounding out the deck are four regular Wild cards and four Wild Draw Four cards. If your box has 112 cards, set aside the four bonus Wild cards for classic rules.
-->

---
name: setup
layout: split
chapter: Setup
clicks: 2
---

# Deal seven cards and flip one

1. Shuffle the deck and deal **7 cards** face down to each player.
2. Place the remaining stack face down in the center as the **Draw Pile**.
3. Flip the top card beside it to start the **Discard Pile**.
4. Start with the player to the **dealer's left**, moving clockwise.

<div v-click="1" class="setup-note">
  <strong>Reshuffle when empty.</strong> If the Draw Pile runs out mid-round, keep the top discard card on the table and shuffle the rest into a fresh Draw Pile.
</div>

::visual::

<div class="felt-stage">
  <v-switch>
    <template #0-2>
      <div class="setup-piles">
        <div class="pile-slot">
          <PlayCard color="back" value="back" size="md" tag="Draw Pile" />
        </div>
        <div class="pile-arrow" aria-hidden="true">Flip 1</div>
        <div class="pile-slot">
          <PlayCard color="red" value="6" size="md" highlight tag="Discard Pile" />
        </div>
      </div>
      <p class="stage-caption">Keep your 7 cards hidden from other players. Play begins to the dealer's left.</p>
    </template>
    <template #2>
      <div class="opening-flips">
        <h3>If the opening flip is a special card</h3>
        <ul class="flip-rules-list">
          <li><span class="pill-suit red">Action</span> <strong>Skip, Reverse, or Draw Two</strong> applies immediately to the opening seat. Reverse sends the first turn to the dealer, moving counter-clockwise.</li>
          <li><span class="pill-suit wild">Wild</span> The player to the dealer's left calls any starting color and plays.</li>
          <li><span class="pill-suit wild">Wild +4</span> Return it to the Draw Pile, shuffle, and flip a new card.</li>
        </ul>
      </div>
    </template>
  </v-switch>
</div>

<!--
Choose a dealer, shuffle the deck, and deal seven cards to every player. Set the rest of the deck face down as the Draw Pile, then flip the top card face up to start the Discard Pile. Normally, the player to the dealer's left goes first. If that first flipped card is an Action card, obey its effect right away. If it is a regular Wild, the first player picks the starting color. If it is a Wild Draw Four, slide it back into the deck, shuffle, and flip a different card.
-->

---
name: turn-overview
layout: split
surface: felt
chapter: Your turn
clicks: 2
---

# Match one trait or draw one card

On your turn, play **one card** from your hand onto the Discard Pile:

- Match the top card's **color**, **number**, or **symbol**.
- Or play a **Wild** card at any time, even when you hold another playable card.

<div v-click="1" class="turn-draw-box">
  <h2>No playable card?</h2>
  <p>Draw <strong>1 card</strong> from the Draw Pile. If that drawn card matches, you may play it right away. Otherwise keep it and end your turn.</p>
</div>

<div v-click="2" class="turn-forbid">
  Never play a different card that was already in your hand after you draw.
</div>

::visual::

<div class="turn-board">
  <div class="discard-banner">
    <span class="board-label">Active discard</span>
    <PlayCard color="blue" value="7" size="md" />
  </div>

  <div class="hand-tray">
    <span class="board-label">Your hand: 3 legal plays, 2 blocked</span>
    <div class="hand-row">
      <PlayCard color="blue" value="3" size="sm" highlight tag="Color" />
      <PlayCard color="red" value="7" size="sm" highlight tag="Number" />
      <PlayCard color="wild" value="wild" size="sm" highlight tag="Wild" />
      <PlayCard color="yellow" value="4" size="sm" dim tag="Hold" />
      <PlayCard color="green" value="skip" size="sm" dim tag="Hold" />
    </div>
  </div>
</div>

<!--
When your turn arrives, look at the top card of the Discard Pile. Play one card that matches its color, its number, or its action symbol, or play a Wild card. Here, against a Blue 7, you can play a Blue 3, a Red 7, or a Wild. If you have no match, or choose not to play, draw one card from the Draw Pile. You can play that exact drawn card immediately if it fits, but you cannot play a different card from your hand after drawing.
-->

---
name: action-cards
layout: cards
chapter: Action cards
clicks: 4
---

# Control the table with action cards

Match the active color or match the same symbol on top of the Discard Pile.

::grid::

<div class="action-grid">
  <div class="action-tile">
    <PlayCard color="red" value="skip" size="sm" />
    <h2>Skip</h2>
    <p>Cost the next player in turn order their entire turn. Play passes to the seat after them.</p>
  </div>

  <div v-click="1" class="action-tile">
    <PlayCard color="green" value="reverse" size="sm" />
    <h2>Reverse</h2>
    <p>Flip the direction of play between clockwise and counter-clockwise.</p>
  </div>

  <div v-click="2" class="action-tile">
    <PlayCard color="blue" value="draw2" size="sm" />
    <h2>Draw Two</h2>
    <p>Force the next player to draw <strong>2 cards</strong> from the Draw Pile and lose their turn.</p>
  </div>

  <div v-click="3" class="action-tile">
    <PlayCard color="wild" value="wild" size="sm" />
    <h2>Wild</h2>
    <p>Play on any card and announce the color that continues play: Red, Yellow, Green, or Blue.</p>
  </div>
</div>

::callout::

<div v-click="4">
  <RuleCallout tone="rule" label="Two-player rule">
    <p>In a 2-player game, <strong>Reverse works exactly like Skip</strong>. Play it and take another turn immediately.</p>
  </RuleCallout>
</div>

<!--
Four cards bend the turn order. Play Skip to jump right over the next player. Play Reverse to flip the table direction. Play Draw Two to make the next seat draw two cards and skip their turn. Play a regular Wild on any color and declare whichever suit you want next. Remember a key two-player detail: when only two people are playing, Reverse acts just like Skip, giving you another turn right away.
-->

---
name: draw-stacking
layout: versus
surface: felt
chapter: Missed rule · Draw stacking
clicks: 2
---

# You cannot stack Draw cards in official Uno

Passing a penalty down the table is the most common house rule, not the rulebook standard.

::left::

<div class="versus-panel">
  <div class="panel-header">
    <span class="status-chip chip-myth">House rule myth</span>
    <h2 v-mark.crossed-off.red="1">Stacking +2 onto +2</h2>
  </div>
  <div class="card-chain">
    <PlayCard color="blue" value="draw2" size="sm" />
    <span class="chain-op">+</span>
    <PlayCard color="red" value="draw2" size="sm" />
    <span class="chain-op">=</span>
    <span class="chain-result bad">Next seat draws 4?</span>
  </div>
  <p>Under official rules, you <strong>cannot</strong> play your own Draw Two or Wild Draw Four to dodge an incoming draw penalty.</p>
</div>

::right::

<div v-click="2" class="versus-panel">
  <div class="panel-header">
    <span class="status-chip chip-official">Official Mattel rule</span>
    <h2>Draw and yield your turn</h2>
  </div>
  <div class="card-chain">
    <PlayCard color="blue" value="draw2" size="sm" highlight />
    <span class="chain-op">then</span>
    <div class="draw-outcome">
      <strong>You draw 2 cards</strong>
      <span>Your turn ends immediately</span>
    </div>
  </div>
  <p>Once you draw your penalty cards, the player <strong>after you</strong> starts a normal turn and may play any matching card, including another Draw Two.</p>
</div>

::callout::

<RuleCallout tone="myth" label="Before you deal">
  <p>State up front whether your table plays strict official rules or house-rule stacking so nobody argues mid-hand.</p>
</RuleCallout>

<!--
Here is the rule most tables get wrong. In official Uno, you cannot stack a Draw Two on top of a Draw Two, and you cannot stack a Wild Draw Four either. When the player before you drops a Draw Two, you must draw two cards and lose your turn. Only after your skipped turn ends can the next player legally play another Draw Two on their own turn. If your group loves stacking, agree on that house rule before you deal.
-->

---
name: wild-draw-four
layout: split
chapter: Wild Draw Four and challenges
clicks: 2
---

# Challenge a suspicious Wild Draw Four

Play **Wild Draw Four** to choose the next color and force the next seat to draw 4 cards and lose their turn.

**Color restriction.** Play this card **only when you hold zero cards matching the active color**. Holding matching numbers, action symbols, or other Wilds is legal.

<div v-click="1" class="challenge-grid">
  <div class="challenge-card guilty">
    <span class="c-tag">Challenger wins · Illegal play</span>
    <p>You held the active color. <strong>You draw the 4 cards</strong> instead.</p>
  </div>
  <div v-click="2" class="challenge-card innocent">
    <span class="c-tag">Challenger loses · Legal play</span>
    <p>Your hand had no active color. The challenger draws <strong>6 cards</strong>, 4 plus a 2-card penalty, and loses their turn.</p>
  </div>
</div>

::visual::

<figure class="uno-art-frame challenge-frame">
  <img src="./assets/challenge-hand.webp" alt="A player privately reveals four geometric cards across green felt while a black four-color wild card rests on the table." />
  <figcaption>Suspect a bluff? Challenge before drawing to inspect the player's hand privately.</figcaption>
</figure>

<!--
Wild Draw Four is the strongest card in the deck, and it comes with a bluffing catch. You may play it only when you have no cards in your hand that match the current active color. Matching numbers or symbols in your hand do not block you, only the active color does. If you are targeted and suspect the player actually has that color, challenge them before you draw. They must show you their hand privately. Catch them bluffing, and they draw the four cards instead. Guess wrong, and you draw six cards total and lose your turn.
-->

---
name: calling-uno
layout: split
surface: felt
chapter: Calling UNO and going out
clicks: 2
---

# Call "UNO!" on your second-to-last card

- Say **"UNO!"** out loud as you place your second-to-last card on the Discard Pile, leaving **1 card** in your hand.
- **Caught silent.** If an opponent calls you out **before the next player begins their turn** by playing or drawing, draw **2 penalty cards**.
- **Safe window.** Once the next player draws or plays a card, nobody can penalize you.

<div v-click="1" class="going-out-box">
  <h2>Ending the round</h2>
  <p>Play your final card to end the round at once.</p>
  <p v-click="2" class="last-draw-note">If your final card is a <strong>Draw Two</strong> or <strong>Wild Draw Four</strong>, the next player must still draw those 2 or 4 cards before points are counted.</p>
</div>

::visual::

<figure class="uno-art-frame">
  <img src="./assets/final-card.webp" alt="A hand places a final red card onto the central discard stack while opponents still hold blue, yellow, and green cards." />
</figure>

<!--
The moment you play your next-to-last card, call out "UNO!" to warn the table that you have one card left. If you forget and someone catches you before the next player either plays a card or draws from the deck, you must draw two penalty cards. Play your last card to end the round immediately. Note one final detail: if you go out on a Draw Two or Wild Draw Four, the next player still draws those penalty cards before everyone counts points.
-->

---
name: scoring
layout: cards
chapter: Scoring and winning
clicks: 2
---

# Count leftover hands to reach 500 points

When you go out, score every card still held by your opponents.

::grid::

<div class="scoring-layout">
  <div class="score-tiers">
    <div class="score-tier">
      <PlayCard color="yellow" value="8" size="xs" />
      <div>
        <h3>Number cards, 0 through 9</h3>
        <p><strong>Face value</strong> from 0 to 9 points</p>
      </div>
    </div>
    <div class="score-tier">
      <PlayCard color="blue" value="draw2" size="xs" />
      <div>
        <h3>Skip, Reverse, Draw Two</h3>
        <p><strong>20 points</strong> each</p>
      </div>
    </div>
    <div class="score-tier">
      <PlayCard color="wild" value="wild4" size="xs" />
      <div>
        <h3>Wild and Wild Draw Four</h3>
        <p><strong>50 points</strong> each</p>
      </div>
    </div>
  </div>

  <div v-click="1" class="score-example">
    <span class="example-kicker">Worked round score</span>
    <div class="example-cards">
      <PlayCard color="red" value="8" size="xs" tag="8 pts" />
      <span class="plus-sign">+</span>
      <PlayCard color="blue" value="draw2" size="xs" tag="20 pts" />
      <span class="plus-sign">+</span>
      <PlayCard color="wild" value="wild" size="xs" tag="50 pts" />
      <span class="plus-sign">=</span>
      <div class="total-pill"><strong>78</strong><span>pts</span></div>
    </div>
    <p>Shuffle all 108 cards and deal a new round until one player reaches <strong v-mark.underline.yellow="2">500 points</strong>.</p>
  </div>
</div>

::callout::

<RuleCallout tone="tip" label="Quick single-round option">
  <p>Short on time? Skip point tracking and crown the first player who empties their hand as the winner.</p>
</RuleCallout>

<!--
When a round ends, the player who went out collects points for every card left in everyone else's hands. Number cards score their face value from zero to nine. Skip, Reverse, and Draw Two score twenty points each. Wild and Wild Draw Four score fifty points each. For example, an opponent caught holding a Red 8, a Blue Draw Two, and a Wild hands you 78 points. Keep a running tally across rounds until one player hits 500 points to win, or play a single hand for a quick game.
-->
