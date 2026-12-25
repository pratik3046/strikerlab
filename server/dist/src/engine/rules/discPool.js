const COINS_PER_PLAYER = 9;
function otherPlayer(player) {
    return player === 0 ? 1 : 0;
}
function ownColor(state, player) {
    return state.playerColors[player];
}
function playerLabel(state, player) {
    return state.playerColors[player] === 'white' ? 'White' : 'Black';
}
/**
 * Disc Pool rule engine:
 * - No Queen on the board (9 White vs 9 Black = 18 coins total).
 * - Player 0 chooses White or Black; Player 1 receives the opposite color.
 * - Own coin pocketed: +1 count & continuation turn.
 * - Opponent coin pocketed: +1 to opponent; turn passes unless an own coin also fell.
 * - Striker foul: turn passes and 1 own pocketed coin returns to center (or queues a due).
 * - First player to have all 9 of their own coins pocketed wins immediately.
 */
export const discPoolRules = {
    mode: 'disc-pool',
    createInitialState(preferredColor = 'white') {
        const p0Color = preferredColor === 'black' ? 'black' : 'white';
        const p1Color = p0Color === 'white' ? 'black' : 'white';
        return {
            mode: 'disc-pool',
            activePlayer: 0,
            playerColors: [p0Color, p1Color],
            scores: [0, 0],
            pocketedByPlayer: [0, 0],
            targetScore: COINS_PER_PLAYER,
            dueCoins: [0, 0],
            queenStatus: 'none',
            winner: null,
            matchOver: false,
            lastMessage: `Break shot — ${p0Color === 'white' ? 'White' : 'Black'} to play`,
        };
    },
    resolveTurn(state, summary, remainingCounts) {
        const active = state.activePlayer;
        const opp = otherPlayer(active);
        const myColor = ownColor(state, active);
        const oppColor = ownColor(state, opp);
        const events = [];
        const respawns = [];
        let myPocketedNow = 0;
        let oppPocketedNow = 0;
        for (let i = 0; i < summary.pocketedKinds.length; i++) {
            const kind = summary.pocketedKinds[i];
            if (kind === myColor) {
                myPocketedNow += 1;
            }
            else if (kind === oppColor) {
                oppPocketedNow += 1;
            }
        }
        state.pocketedByPlayer[active] += myPocketedNow;
        state.pocketedByPlayer[opp] += oppPocketedNow;
        let bonusTurn = false;
        if (summary.strikerPocketed) {
            events.push({
                kind: 'foul',
                message: `Foul! ${playerLabel(state, active)} pocketed the striker`,
                player: active,
            });
            if (state.pocketedByPlayer[active] > 0) {
                state.pocketedByPlayer[active] -= 1;
                respawns.push({ kind: myColor });
                events.push({
                    kind: 'due',
                    message: 'Foul — 1 coin returned',
                    player: active,
                });
            }
            else {
                events[events.length - 1].message = 'Foul — turn passed';
            }
        }
        else {
            if (myPocketedNow > 0) {
                bonusTurn = true;
                events.push({
                    kind: 'bonus-turn',
                    message: `${playerLabel(state, active)} scores — shoot again`,
                    player: active,
                });
            }
        }
        state.scores[0] = state.pocketedByPlayer[0];
        state.scores[1] = state.pocketedByPlayer[1];
        const effectiveWhiteLeft = remainingCounts.white + respawns.filter((r) => r.kind === 'white').length;
        const effectiveBlackLeft = remainingCounts.black + respawns.filter((r) => r.kind === 'black').length;
        let matchOver = false;
        let winner = null;
        if (effectiveWhiteLeft <= 0 && effectiveBlackLeft <= 0) {
            matchOver = true;
            winner = state.scores[0] >= state.scores[1] ? 0 : 1;
        }
        else if (effectiveWhiteLeft <= 0) {
            matchOver = true;
            winner = state.playerColors[0] === 'white' ? 0 : 1;
        }
        else if (effectiveBlackLeft <= 0) {
            matchOver = true;
            winner = state.playerColors[0] === 'black' ? 0 : 1;
        }
        const nextPlayer = matchOver ? active : bonusTurn ? active : opp;
        if (matchOver && winner !== null) {
            state.matchOver = true;
            state.winner = winner;
            state.lastMessage = `${playerLabel(state, winner)} wins Disc Pool!`;
            events.push({
                kind: 'match-end',
                message: state.lastMessage,
                player: winner,
            });
        }
        else {
            state.activePlayer = nextPlayer;
            if (events.length === 0) {
                state.lastMessage = `${playerLabel(state, nextPlayer)} to play`;
                events.push({
                    kind: 'turn-switch',
                    message: state.lastMessage,
                    player: nextPlayer,
                });
            }
            else {
                state.lastMessage = events[events.length - 1].message;
            }
        }
        return {
            nextPlayer,
            bonusTurn: !matchOver && bonusTurn,
            events,
            respawns,
            matchOver,
            winner,
        };
    },
    getTargetKinds(state, player) {
        return [ownColor(state, player)];
    },
};
//# sourceMappingURL=discPool.js.map