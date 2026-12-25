const TARGET_SCORE = 120;
const WHITE_POINTS = 20;
const BLACK_POINTS = 10;
const QUEEN_POINTS = 50;
const FOUL_PENALTY = 10;
function otherPlayer(player) {
    return player === 0 ? 1 : 0;
}
function playerLabel(player) {
    return player === 0 ? 'Player 1' : 'Player 2';
}
/**
 * Freestyle Carrom rule engine:
 * - Either player may pocket any coin: White = 20, Black = 10, Queen = 50 (requires cover).
 * - Pocketing any coin without foul grants a bonus turn.
 * - Striker foul deducts 10 points (min 0) and returns any pending Queen.
 * - First to 120 points or highest score when board clears wins.
 */
export const freestyleRules = {
    mode: 'freestyle',
    createInitialState() {
        return {
            mode: 'freestyle',
            activePlayer: 0,
            playerColors: ['white', 'black'],
            scores: [0, 0],
            pocketedByPlayer: [0, 0],
            targetScore: TARGET_SCORE,
            dueCoins: [0, 0],
            queenStatus: 'board',
            winner: null,
            matchOver: false,
            lastMessage: 'Freestyle — First to 120 pts!',
        };
    },
    resolveTurn(state, summary, remainingCounts) {
        const active = state.activePlayer;
        const opp = otherPlayer(active);
        const events = [];
        const respawns = [];
        let coinCountNow = 0;
        let pointsNow = 0;
        let queenPocketedNow = false;
        for (let i = 0; i < summary.pocketedKinds.length; i++) {
            const kind = summary.pocketedKinds[i];
            if (kind === 'white') {
                coinCountNow += 1;
                pointsNow += WHITE_POINTS;
            }
            else if (kind === 'black') {
                coinCountNow += 1;
                pointsNow += BLACK_POINTS;
            }
            else if (kind === 'queen') {
                queenPocketedNow = true;
            }
        }
        const pendingQueenKey = active === 0 ? 'pending-p0' : 'pending-p1';
        const coveredQueenKey = active === 0 ? 'covered-p0' : 'covered-p1';
        const wasQueenPending = state.queenStatus === pendingQueenKey;
        if (queenPocketedNow) {
            state.queenStatus = pendingQueenKey;
            events.push({
                kind: 'queen-pocket',
                message: `${playerLabel(active)} pocketed the Queen (50 pts) — cover it!`,
                player: active,
            });
        }
        let bonusTurn = false;
        if (summary.strikerPocketed) {
            if (state.scores[active] > 0) {
                state.scores[active] = Math.max(0, state.scores[active] - FOUL_PENALTY);
                events.push({
                    kind: 'foul',
                    message: `Foul! ${playerLabel(active)} -${FOUL_PENALTY} pts`,
                    player: active,
                });
            }
            else {
                events.push({
                    kind: 'foul',
                    message: 'Foul — turn passed',
                    player: active,
                });
            }
            if (state.queenStatus === pendingQueenKey) {
                state.queenStatus = 'board';
                respawns.push({ kind: 'queen' });
                events.push({
                    kind: 'queen-returned',
                    message: 'Queen returned to center',
                    player: active,
                });
            }
        }
        else {
            if (coinCountNow > 0) {
                state.scores[active] += pointsNow;
                state.pocketedByPlayer[active] += coinCountNow;
                bonusTurn = true;
            }
            if (state.queenStatus === pendingQueenKey) {
                if (coinCountNow > 0) {
                    state.queenStatus = coveredQueenKey;
                    state.scores[active] += QUEEN_POINTS;
                    events.push({
                        kind: 'queen-covered',
                        message: `${playerLabel(active)} covered Queen! +${pointsNow + QUEEN_POINTS} pts`,
                        player: active,
                    });
                    bonusTurn = true;
                }
                else if (wasQueenPending) {
                    state.queenStatus = 'board';
                    respawns.push({ kind: 'queen' });
                    events.push({
                        kind: 'queen-returned',
                        message: 'Queen not covered — returned to center',
                        player: active,
                    });
                }
                else {
                    bonusTurn = true;
                }
            }
            else if (coinCountNow > 0) {
                events.push({
                    kind: 'bonus-turn',
                    message: `${playerLabel(active)} +${pointsNow} pts — shoot again`,
                    player: active,
                });
            }
        }
        const totalRemaining = remainingCounts.white +
            remainingCounts.black +
            remainingCounts.queen +
            respawns.length;
        let matchOver = false;
        let winner = null;
        if (state.scores[active] >= state.targetScore) {
            matchOver = true;
            winner = active;
        }
        else if (totalRemaining <= 0) {
            matchOver = true;
            winner = state.scores[0] >= state.scores[1] ? 0 : 1;
        }
        const nextPlayer = matchOver ? active : bonusTurn ? active : opp;
        if (matchOver && winner !== null) {
            state.matchOver = true;
            state.winner = winner;
            state.lastMessage = `${playerLabel(winner)} wins Freestyle (${state.scores[winner]} pts)!`;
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
        const pendingKey = player === 0 ? 'pending-p0' : 'pending-p1';
        if (state.queenStatus === pendingKey) {
            return ['white', 'black'];
        }
        if (state.queenStatus === 'board') {
            return ['queen', 'white', 'black'];
        }
        return ['white', 'black'];
    },
};
//# sourceMappingURL=freestyle.js.map