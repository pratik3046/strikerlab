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
 * Classic Carrom rule engine:
 * - Player 0 chooses White or Black (9 coins); Player 1 receives the opposite color.
 * - Pocketing own coin grants a bonus turn.
 * - Queen must be covered by pocketing an own coin on the same or next shot; otherwise it returns.
 * - Striker foul returns 1 own pocketed coin (or adds a pending due) and ends the turn.
 */
export const classicCarromRules = {
    mode: 'carrom',
    createInitialState(preferredColor = 'white') {
        const p0Color = preferredColor === 'black' ? 'black' : 'white';
        const p1Color = p0Color === 'white' ? 'black' : 'white';
        return {
            mode: 'carrom',
            activePlayer: 0,
            playerColors: [p0Color, p1Color],
            scores: [0, 0],
            pocketedByPlayer: [0, 0],
            targetScore: COINS_PER_PLAYER,
            dueCoins: [0, 0],
            queenStatus: 'board',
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
        let queenPocketedNow = false;
        for (let i = 0; i < summary.pocketedKinds.length; i++) {
            const kind = summary.pocketedKinds[i];
            if (kind === myColor) {
                myPocketedNow += 1;
            }
            else if (kind === oppColor) {
                oppPocketedNow += 1;
            }
            else if (kind === 'queen') {
                queenPocketedNow = true;
            }
        }
        // Track pocketed counts
        state.pocketedByPlayer[active] += myPocketedNow;
        state.pocketedByPlayer[opp] += oppPocketedNow;
        const pendingQueenKey = active === 0 ? 'pending-p0' : 'pending-p1';
        const coveredQueenKey = active === 0 ? 'covered-p0' : 'covered-p1';
        const wasQueenPending = state.queenStatus === pendingQueenKey;
        const queenWasOnBoard = state.queenStatus === 'board';
        const myRemainingAfter = myColor === 'white' ? remainingCounts.white : remainingCounts.black;
        const lastCoinBeforeQueenFoul = myPocketedNow > 0 && myRemainingAfter === 0 && !queenPocketedNow && queenWasOnBoard;
        if (queenPocketedNow) {
            state.queenStatus = pendingQueenKey;
            events.push({
                kind: 'queen-pocket',
                message: `${playerLabel(state, active)} pocketed the Queen — cover it!`,
                player: active,
            });
        }
        let bonusTurn = false;
        // Handle striker foul and/or last-coin-before-Queen foul
        if (summary.strikerPocketed || lastCoinBeforeQueenFoul) {
            if (summary.strikerPocketed) {
                events.push({
                    kind: 'foul',
                    message: `Foul! ${playerLabel(state, active)} pocketed the striker`,
                    player: active,
                });
                // Return pending queen on striker foul
                if (state.queenStatus === pendingQueenKey) {
                    state.queenStatus = 'board';
                    respawns.push({ kind: 'queen' });
                    events.push({
                        kind: 'queen-returned',
                        message: 'Queen returned to center',
                        player: active,
                    });
                }
                // Return 1 own coin only if the player has already scored (> 0). Never queue debt at 0.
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
            if (lastCoinBeforeQueenFoul) {
                // Must pocket Queen before clearing the final own coin — return 1 own coin to center.
                if (state.pocketedByPlayer[active] > 0) {
                    state.pocketedByPlayer[active] -= 1;
                    respawns.push({ kind: myColor });
                }
                events.push({
                    kind: 'foul',
                    message: 'Foul — must pocket Queen first!',
                    player: active,
                });
            }
        }
        else {
            // Queen cover check
            if (state.queenStatus === pendingQueenKey) {
                if (myPocketedNow > 0) {
                    state.queenStatus = coveredQueenKey;
                    events.push({
                        kind: 'queen-covered',
                        message: `${playerLabel(state, active)} covered the Queen!`,
                        player: active,
                    });
                    bonusTurn = true;
                }
                else if (wasQueenPending) {
                    // Had pending queen from previous shot and failed to cover it
                    state.queenStatus = 'board';
                    respawns.push({ kind: 'queen' });
                    events.push({
                        kind: 'queen-returned',
                        message: 'Queen not covered — returned to center',
                        player: active,
                    });
                }
                else {
                    // Just pocketed queen on this shot, grant bonus turn to cover
                    bonusTurn = true;
                }
            }
            else if (myPocketedNow > 0) {
                bonusTurn = true;
                events.push({
                    kind: 'bonus-turn',
                    message: `${playerLabel(state, active)} scores — shoot again`,
                    player: active,
                });
            }
        }
        // Update numeric scores (own coins pocketed + 3 bonus for covered queen)
        state.scores[0] =
            state.pocketedByPlayer[0] + (state.queenStatus === 'covered-p0' ? 3 : 0);
        state.scores[1] =
            state.pocketedByPlayer[1] + (state.queenStatus === 'covered-p1' ? 3 : 0);
        // Check respawned remaining counts when determining victory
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
            state.lastMessage = `${playerLabel(state, winner)} wins Classic Carrom!`;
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
        const color = ownColor(state, player);
        const pendingKey = player === 0 ? 'pending-p0' : 'pending-p1';
        if (state.queenStatus === pendingKey) {
            // Must cover queen with own color!
            return [color];
        }
        if (state.queenStatus === 'board') {
            return [color, 'queen'];
        }
        return [color];
    },
};
//# sourceMappingURL=classicCarrom.js.map