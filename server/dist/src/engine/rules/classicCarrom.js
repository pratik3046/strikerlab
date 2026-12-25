const COINS_PER_PLAYER = 9;
function otherPlayer(player) {
    return player === 0 ? 1 : 0;
}
function ownColor(player) {
    return player === 0 ? 'white' : 'black';
}
function playerLabel(player) {
    return player === 0 ? 'White' : 'Black';
}
/**
 * Classic Carrom rule engine:
 * - Player 0 = White (9 coins), Player 1 = Black (9 coins).
 * - Pocketing own coin grants a bonus turn.
 * - Queen must be covered by pocketing an own coin on the same or next shot; otherwise it returns.
 * - Striker foul returns 1 own pocketed coin (or adds a pending due) and ends the turn.
 */
export const classicCarromRules = {
    mode: 'carrom',
    createInitialState() {
        return {
            mode: 'carrom',
            activePlayer: 0,
            scores: [0, 0],
            pocketedByPlayer: [0, 0],
            targetScore: COINS_PER_PLAYER,
            dueCoins: [0, 0],
            queenStatus: 'board',
            winner: null,
            matchOver: false,
            lastMessage: 'Break shot — White to play',
        };
    },
    resolveTurn(state, summary, remainingCounts) {
        const active = state.activePlayer;
        const opp = otherPlayer(active);
        const myColor = ownColor(active);
        const oppColor = ownColor(opp);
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
        if (queenPocketedNow) {
            state.queenStatus = pendingQueenKey;
            events.push({
                kind: 'queen-pocket',
                message: `${playerLabel(active)} pocketed the Queen — cover it!`,
                player: active,
            });
        }
        let bonusTurn = false;
        // Handle striker foul
        if (summary.strikerPocketed) {
            events.push({
                kind: 'foul',
                message: `Foul! ${playerLabel(active)} pocketed the striker`,
                player: active,
            });
            // Return pending queen on foul
            if (state.queenStatus === pendingQueenKey) {
                state.queenStatus = 'board';
                respawns.push({ kind: 'queen' });
                events.push({
                    kind: 'queen-returned',
                    message: 'Queen returned to center',
                    player: active,
                });
            }
            // Return 1 own coin as due penalty if player has any pocketed, otherwise queue it
            if (state.pocketedByPlayer[active] > 0) {
                state.pocketedByPlayer[active] -= 1;
                respawns.push({ kind: myColor });
                events.push({
                    kind: 'due',
                    message: `Due coin returned for ${playerLabel(active)}`,
                    player: active,
                });
            }
            else {
                state.dueCoins[active] += 1;
            }
        }
        else {
            // Pay off any queued due coins when pocketing own coin
            while (state.dueCoins[active] > 0 && myPocketedNow > 0 && state.pocketedByPlayer[active] > 0) {
                state.dueCoins[active] -= 1;
                state.pocketedByPlayer[active] -= 1;
                respawns.push({ kind: myColor });
                events.push({
                    kind: 'due',
                    message: `Due coin cleared for ${playerLabel(active)}`,
                    player: active,
                });
            }
            // Queen cover check
            if (state.queenStatus === pendingQueenKey) {
                if (myPocketedNow > 0) {
                    state.queenStatus = coveredQueenKey;
                    events.push({
                        kind: 'queen-covered',
                        message: `${playerLabel(active)} covered the Queen!`,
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
                    message: `${playerLabel(active)} scores — shoot again`,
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
            winner = 0;
        }
        else if (effectiveBlackLeft <= 0) {
            matchOver = true;
            winner = 1;
        }
        const nextPlayer = matchOver ? active : bonusTurn ? active : opp;
        if (matchOver && winner !== null) {
            state.matchOver = true;
            state.winner = winner;
            state.lastMessage = `${playerLabel(winner)} wins Classic Carrom!`;
            events.push({
                kind: 'match-end',
                message: state.lastMessage,
                player: winner,
            });
        }
        else {
            state.activePlayer = nextPlayer;
            if (events.length === 0) {
                state.lastMessage = `${playerLabel(nextPlayer)} to play`;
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
        const color = ownColor(player);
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