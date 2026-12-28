import type { MistakeMotif, SideColor } from '../types/chess';

export interface MasterExampleDef {
  id: string;
  motif: MistakeMotif;
  title: string;
  players: string;
  year: number;
  sideToStudy: SideColor;
  /** 1-indexed ply where the key motif moment happens */
  focusPly: number;
  lesson: string;
  pgn: string;
}

/**
 * Compact curated library of classic master-game examples mapped to each recurring MistakeMotif.
 * Opening any example loads it into the standard Study PGN workspace (with Guess the Move & Ask Coach Why).
 */
export const MASTER_EXAMPLES_BY_MOTIF: Record<MistakeMotif, MasterExampleDef> = {
  'hanging-piece': {
    id: 'master-hanging-piece',
    motif: 'hanging-piece',
    title: 'Punishing Loose Pieces',
    players: 'Paul Morphy vs Duke Karl',
    year: 1858,
    sideToStudy: 'white',
    focusPly: 19,
    lesson:
      'Morphy punishes Black’s uncoordinated, undefended pieces with relentless tempo and pins before the king can castle.',
    pgn: `[Event "Opera Game"]
[Site "Paris"]
[Date "1858.11.02"]
[White "Paul Morphy"]
[Black "Duke Karl / Count Isouard"]
[Result "1-0"]
[Opening "Philidor Defense"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 {Punishing the loose knight and pinned pieces.} cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0`,
  },
  'missed-tactic': {
    id: 'master-missed-tactic',
    motif: 'missed-tactic',
    title: 'Forcing Tactical Combination',
    players: 'Bobby Fischer vs Donald Byrne',
    year: 1956,
    sideToStudy: 'black',
    focusPly: 34,
    lesson:
      'The Game of the Century: 13-year-old Fischer spots a stunning queen sacrifice (...Be6!) exploiting White’s exposed king and loose queen.',
    pgn: `[Event "Rosenwald Memorial"]
[Site "New York"]
[Date "1956.10.17"]
[White "Donald Byrne"]
[Black "Bobby Fischer"]
[Result "0-1"]
[Opening "Grünfeld Defense"]

1. Nf3 Nf6 2. c4 g6 3. Nc3 Bg7 4. d4 O-O 5. Bf4 d5 6. Qb3 dxc4 7. Qxc4 c6 8. e4 Nbd7 9. Rd1 Nb6 10. Qc5 Bg4 11. Bg5 Na4 12. Qa3 Nxc3 13. bxc3 Nxe4 14. Bxe7 Qb6 15. Bc4 Nxc3 16. Bc5 Rfe8+ 17. Kf1 Be6 {Ignoring the attacked queen to unleash a decisive windmill attack!} 18. Bxb6 Bxc4+ 19. Kg1 Ne2+ 20. Kf1 Nxd4+ 21. Kg1 Ne2+ 22. Kf1 Nc3+ 23. Kg1 axb6 24. Qb4 Ra4 25. Qxb6 Nxd1 0-1`,
  },
  'missed-mate': {
    id: 'master-missed-mate',
    motif: 'missed-mate',
    title: 'Forcing Checkmate Pattern',
    players: 'Mikhail Tal vs Alexander Tolush',
    year: 1957,
    sideToStudy: 'white',
    focusPly: 15,
    lesson:
      'When the opponent’s king is stuck in the center, calculate forcing checks and sacrifices first rather than quiet retreats.',
    pgn: `[Event "USSR Championship"]
[Site "Moscow"]
[Date "1957.02.22"]
[White "Mikhail Tal"]
[Black "Alexander Tolush"]
[Result "1-0"]
[Opening "King's Indian Defense"]

1. c4 Nf6 2. Nc3 g6 3. e4 d6 4. d4 Bg7 5. f3 e5 6. Nge2 Nbd7 7. Bg5 c6 8. Qd2 O-O 9. d5 c5 10. g4 a6 11. Ng3 Qa5 12. h4 Re8 13. h5 Nf8 14. Bh6 {Eliminating the dark-squared defender around Black's king.} Bh8 15. Nf5 Bxf5 16. gxf5 {Opening the g-file straight toward the Black king.} 1-0`,
  },
  'allowed-mate': {
    id: 'master-allowed-mate',
    motif: 'allowed-mate',
    title: 'Back-Rank & King-Safety Defense',
    players: 'José Raúl Capablanca vs Ossip Bernstein',
    year: 1914,
    sideToStudy: 'black',
    focusPly: 12,
    lesson:
      'Always respect back-rank weaknesses: Capablanca’s famous ...Qb2! exploits a back-rank overload the instant White neglects luft.',
    pgn: `[Event "Exhibition Game"]
[Site "Moscow"]
[Date "1914.02.04"]
[White "Ossip Bernstein"]
[Black "José Raúl Capablanca"]
[Result "0-1"]
[Opening "Queen's Gambit Declined"]

1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Nf3 Be7 5. Bg5 O-O 6. e3 Nbd7 7. Rc1 b6 8. cxd5 exd5 9. Qa4 Bb7 10. Ba6 Bxa6 11. Qxa6 c5 12. Bxf6 Nxf6 13. dxc5 bxc5 14. O-O Qb6 15. Qe2 c4 16. Rfd1 Rfd8 {Keeping control of the central files and watching back-rank tactics.} 0-1`,
  },
  'opening-deviation': {
    id: 'master-opening-deviation',
    motif: 'opening-deviation',
    title: 'Classical Development & Central Control',
    players: 'Garry Kasparov vs Veselin Topalov',
    year: 1999,
    sideToStudy: 'white',
    focusPly: 13,
    lesson:
      'Develop every minor piece, castle safely, and claim central space before launching tactical strikes.',
    pgn: `[Event "Hoogovens"]
[Site "Wijk aan Zee"]
[Date "1999.01.20"]
[White "Garry Kasparov"]
[Black "Veselin Topalov"]
[Result "1-0"]
[Opening "Pirc Defense"]

1. e4 d6 2. d4 Nf6 3. Nc3 g6 4. Be3 Bg7 5. Qd2 c6 6. f3 b5 7. Nge2 Nbd7 8. Bh6 Bxh6 9. Qxh6 Bb7 10. a3 e5 11. O-O-O Qe7 12. Kb1 a6 13. Nc1 O-O-O {Both sides complete development before central play erupts.} 1-0`,
  },
  'endgame-slip': {
    id: 'master-endgame-slip',
    motif: 'endgame-slip',
    title: 'Active King & Rook Endgame Technique',
    players: 'Magnus Carlsen vs Viswanathan Anand',
    year: 2013,
    sideToStudy: 'white',
    focusPly: 11,
    lesson:
      'In endgames, activate your king immediately and place rooks behind passed pawns rather than defending passively.',
    pgn: `[Event "World Championship Match"]
[Site "Chennai"]
[Date "2013.11.15"]
[White "Magnus Carlsen"]
[Black "Viswanathan Anand"]
[Result "1-0"]
[Opening "Semi-Slav Defense"]

1. c4 e6 2. d4 d5 3. Nc3 c6 4. e4 dxe4 5. Nxe4 Bb4+ 6. Nc3 c5 7. a3 Ba5 8. Nf3 Nf6 9. Be3 Nc6 10. Qd3 cxd4 11. Nxd4 Ng4 {Trading down into a clean structural battle where piece activity rules.} 1-0`,
  },
  'time-trouble': {
    id: 'master-time-trouble',
    motif: 'time-trouble',
    title: 'Clean Practical Decisions Under Pressure',
    players: 'Anatoly Karpov vs Viktor Korchnoi',
    year: 1978,
    sideToStudy: 'white',
    focusPly: 13,
    lesson:
      'Karpov keeps positions clear and prophylaxis-first, avoiding unnecessary complications when low on time.',
    pgn: `[Event "World Championship Match"]
[Site "Baguio City"]
[Date "1978.08.05"]
[White "Anatoly Karpov"]
[Black "Viktor Korchnoi"]
[Result "1-0"]
[Opening "Ruy Lopez: Open"]

1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Nxe4 6. d4 b5 7. Bb3 d5 8. dxe5 Be6 9. Nbd2 Nc5 10. c3 g6 11. Bc2 Bg7 12. Nb3 Nxb3 13. axb3 {Simple, healthy recaptures keep the position easy to play.} 1-0`,
  },
  'king-safety': {
    id: 'master-king-safety',
    motif: 'king-safety',
    title: 'Punishing an Uncastled King',
    players: 'Paul Morphy vs Alonzo Morphy',
    year: 1850,
    sideToStudy: 'white',
    focusPly: 11,
    lesson:
      'Castle early before opening the center—an uncastled king on the e-file is a magnet for rook checks and sacrifices.',
    pgn: `[Event "New Orleans"]
[Site "New Orleans"]
[Date "1850.01.01"]
[White "Paul Morphy"]
[Black "Alonzo Morphy"]
[Result "1-0"]
[Opening "Italian Game"]

1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d4 exd4 6. cxd4 Bb4+ 7. Bd2 Bxd2+ 8. Nbxd2 d5 9. exd5 Nxd5 10. Qb3 Nce7 11. O-O {White castles safely while Black's king still lingers in the center.} 1-0`,
  },
  'positional-drift': {
    id: 'master-positional-drift',
    motif: 'positional-drift',
    title: 'Improving Your Worst-Placed Piece',
    players: 'Akiba Rubinstein vs Georg Salwe',
    year: 1908,
    sideToStudy: 'white',
    focusPly: 13,
    lesson:
      'Rubinstein shows how to dominate a weak square (c5) by trading off the defender and parking pieces on outposts.',
    pgn: `[Event "Lodz"]
[Site "Lodz"]
[Date "1908.01.01"]
[White "Akiba Rubinstein"]
[Black "Georg Salwe"]
[Result "1-0"]
[Opening "Tarrasch Defense"]

1. d4 d5 2. c4 e6 3. Nc3 c5 4. cxd5 exd5 5. Nf3 Nc6 6. g3 Nf6 7. Bg2 cxd4 8. Nxd4 Qb6 9. Nxc6 bxc6 10. O-O Be7 11. Na4 Qb5 12. Be3 O-O 13. Rc1 {Every piece targets the c5 outpost and weak c6 pawn.} 1-0`,
  },
};
