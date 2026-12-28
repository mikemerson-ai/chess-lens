import { Chess } from 'chessops/chess';
import { makeFen } from 'chessops/fen';
import { makeSanAndPlay, parseSan } from 'chessops/san';
import { makeUci } from 'chessops/util';
import type { BookMoveOption } from '../types/chess';
import { normalizeFenKey } from './pgnParser';

interface EcoLineDef {
  eco: string;
  name: string;
  moves: string;
}

/**
 * Rich built-in offline ECO opening book covering major systems, defenses, gambits, and sub-lines.
 * Indexed by normalized FEN so transpositions match automatically!
 */
const ECO_LINES: EcoLineDef[] = [
  // Shared Root Prefixes (so ply 1-4 show accurate general opening names)
  { eco: 'B00', name: "King's Pawn Opening", moves: '1. e4' },
  { eco: 'D00', name: "Queen's Pawn Opening", moves: '1. d4' },
  { eco: 'A10', name: 'English Opening', moves: '1. c4' },
  { eco: 'A04', name: 'Réti Opening', moves: '1. Nf3' },
  { eco: 'C20', name: "King's Pawn Game", moves: '1. e4 e5' },
  { eco: 'C40', name: "King's Knight Opening", moves: '1. e4 e5 2. Nf3' },
  { eco: 'C44', name: "King's Knight Opening", moves: '1. e4 e5 2. Nf3 Nc6' },
  { eco: 'C50', name: 'Italian Game', moves: '1. e4 e5 2. Nf3 Nc6 3. Bc4' },
  { eco: 'C60', name: 'Ruy Lopez', moves: '1. e4 e5 2. Nf3 Nc6 3. Bb5' },
  { eco: 'B20', name: 'Sicilian Defense', moves: '1. e4 c5' },
  { eco: 'B27', name: 'Sicilian Defense', moves: '1. e4 c5 2. Nf3' },
  { eco: 'B10', name: 'Caro-Kann Defense', moves: '1. e4 c6' },
  { eco: 'B12', name: 'Caro-Kann Defense', moves: '1. e4 c6 2. d4 d5' },
  { eco: 'C00', name: 'French Defense', moves: '1. e4 e6' },
  { eco: 'C00', name: 'French Defense', moves: '1. e4 e6 2. d4 d5' },
  { eco: 'D00', name: "Queen's Pawn Game", moves: '1. d4 d5' },
  { eco: 'D06', name: "Queen's Gambit", moves: '1. d4 d5 2. c4' },
  { eco: 'A45', name: 'Indian Defense', moves: '1. d4 Nf6' },
  { eco: 'A50', name: 'Indian Defense', moves: '1. d4 Nf6 2. c4' },
  { eco: 'E00', name: 'Indian Defense', moves: '1. d4 Nf6 2. c4 e6' },
  { eco: 'E60', name: "King's Indian Defense", moves: '1. d4 Nf6 2. c4 g6' },
  { eco: 'C41', name: 'Philidor Defense', moves: '1. e4 e5 2. Nf3 d6' },
  { eco: 'B01', name: 'Scandinavian Defense', moves: '1. e4 d5' },

  // A00–A99: Flank Openings
  { eco: 'A00', name: "Polish Opening", moves: '1. b4' },
  { eco: 'A01', name: "Nimzo-Larsen Attack", moves: '1. b3 e5 2. Bb2 Nc6 3. e3 d5 4. Bb5' },
  { eco: 'A02', name: "Bird's Opening", moves: '1. f4 d5 2. Nf3 Nf6 3. e3 g6' },
  { eco: 'A04', name: "Réti Opening", moves: '1. Nf3 d5 2. c4 d4 3. e3 Nc6' },
  { eco: 'A06', name: "Réti Opening", moves: '1. Nf3 d5 2. g3 Nf6 3. Bg2 c6 4. O-O Bf5' },
  { eco: 'A10', name: "English Opening", moves: '1. c4 e5 2. Nc3 Nf6 3. Nf3 Nc6 4. g3 d5 5. cxd5 Nxd5 6. Bg2' },
  { eco: 'A15', name: "English Opening: Anglo-Indian", moves: '1. c4 Nf6 2. Nc3 e6 3. Nf3 d5 4. d4' },
  { eco: 'A20', name: "English Opening: Reversed Sicilian", moves: '1. c4 e5 2. g3 Nf6 3. Bg2 d5 4. cxd5 Nxd5 5. Nc3' },
  { eco: 'A30', name: "English Opening: Symmetrical", moves: '1. c4 c5 2. Nc3 Nc6 3. g3 g6 4. Bg2 Bg7 5. Nf3 Nf6 6. O-O O-O' },
  { eco: 'A40', name: "Queen's Pawn Game", moves: '1. d4 e6 2. c4 b6 3. Nc3 Bb7' },
  { eco: 'A45', name: "Trompowsky Attack", moves: '1. d4 Nf6 2. Bg5 Ne4 3. Bf4 d5 4. e3 c5' },
  { eco: 'A46', name: "Queen's Pawn: Torre Attack", moves: '1. d4 Nf6 2. Nf3 e6 3. Bg5 c5 4. e3' },
  { eco: 'A52', name: "Budapest Gambit", moves: '1. d4 Nf6 2. c4 e5 3. dxe5 Ng4 4. Bf4 Nc6 5. Nf3 Bb4+' },
  { eco: 'A57', name: "Benko Gambit", moves: '1. d4 Nf6 2. c4 c5 3. d5 b5 4. cxb5 a6 5. bxa6 Bxa6' },
  { eco: 'A60', name: "Modern Benoni", moves: '1. d4 Nf6 2. c4 c5 3. d5 e6 4. Nc3 exd5 5. cxd5 d6 6. e4 g6' },
  { eco: 'A80', name: "Dutch Defense", moves: '1. d4 f5 2. c4 Nf6 3. g3 e6 4. Bg2 Be7 5. Nf3 O-O 6. O-O d6' },
  { eco: 'A87', name: "Dutch Defense: Leningrad", moves: '1. d4 f5 2. g3 Nf6 3. Bg2 g6 4. Nf3 Bg7 5. O-O O-O 6. c4 d6' },

  // B00–B99: Semi-Open Games
  { eco: 'B01', name: "Scandinavian Defense", moves: '1. e4 d5 2. exd5 Qxd5 3. Nc3 Qa5 4. d4 Nf6 5. Nf3 c6 6. Bc4 Bf5' },
  { eco: 'B01', name: "Scandinavian Defense: Modern", moves: '1. e4 d5 2. exd5 Nf6 3. d4 Nxd5 4. Nf3 Bg4 5. Be2 e6' },
  { eco: 'B02', name: "Alekhine's Defense", moves: '1. e4 Nf6 2. e5 Nd5 3. d4 d6 4. Nf3 Bg4 5. Be2 e6 6. O-O' },
  { eco: 'B06', name: "Modern Defense", moves: '1. e4 g6 2. d4 Bg7 3. Nc3 d6 4. Nf3 a6' },
  { eco: 'B07', name: "Pirc Defense", moves: '1. e4 d6 2. d4 Nf6 3. Nc3 g6 4. Nf3 Bg7 5. Be2 O-O 6. O-O' },
  { eco: 'B09', name: "Pirc Defense: Austrian Attack", moves: '1. e4 d6 2. d4 Nf6 3. Nc3 g6 4. f4 Bg7 5. Nf3 O-O 6. Bd3' },

  // Caro-Kann (including the exact line in the user's screenshot!)
  { eco: 'B10', name: "Caro-Kann Defense", moves: '1. e4 c6 2. Nc3 d5 3. Nf3 Bg4 4. h3 Bxf3 5. Qxf3 e6' },
  { eco: 'B10', name: "Caro-Kann Defense: Hillbilly Attack", moves: '1. e4 c6 2. Bc4 d5 3. exd5 cxd5 4. Bb3 Nc6 5. d4 Nf6 6. Nf3 Bg4' },
  { eco: 'B10', name: "Caro-Kann Defense: Two Knights", moves: '1. e4 c6 2. Nf3 d5 3. Nc3 Bg4 4. h3 Bxf3 5. Qxf3 Nf6' },
  { eco: 'B12', name: "Caro-Kann Defense: Advance Variation", moves: '1. e4 c6 2. d4 d5 3. e5 Bf5 4. Nf3 e6 5. Be2 c5 6. Be3' },
  { eco: 'B12', name: "Caro-Kann Defense: Advance Short System", moves: '1. e4 c6 2. d4 d5 3. e5 Bf5 4. Nf3 e6 5. Be2 Nd7 6. O-O' },
  { eco: 'B13', name: "Caro-Kann Defense: Exchange Variation", moves: '1. e4 c6 2. d4 d5 3. exd5 cxd5 4. Bd3 Nc6 5. c3 Nf6 6. Bf4 Bg4' },
  { eco: 'B14', name: "Caro-Kann Defense: Panov Attack", moves: '1. e4 c6 2. d4 d5 3. exd5 cxd5 4. c4 Nf6 5. Nc3 e6 6. Nf3 Bb4' },
  { eco: 'B15', name: "Caro-Kann Defense: Tartakower", moves: '1. e4 c6 2. d4 d5 3. Nc3 dxe4 4. Nxe4 Nf6 5. Nxf6+ exf6' },
  { eco: 'B17', name: "Caro-Kann Defense: Karpov Variation", moves: '1. e4 c6 2. d4 d5 3. Nc3 dxe4 4. Nxe4 Nd7 5. Nf3 Ngf6 6. Ng3' },
  { eco: 'B18', name: "Caro-Kann Defense: Classical Variation", moves: '1. e4 c6 2. d4 d5 3. Nc3 dxe4 4. Nxe4 Bf5 5. Ng3 Bg6 6. h4 h6 7. Nf3 Nd7' },

  // Sicilian Defense
  { eco: 'B20', name: "Sicilian Defense", moves: '1. e4 c5 2. Bc4 e6 3. Nc3 Nc6 4. Nf3 Nf6' },
  { eco: 'B21', name: "Sicilian Defense: Smith-Morra Gambit", moves: '1. e4 c5 2. d4 cxd4 3. c3 dxc3 4. Nxc3 Nc6 5. Nf3 d6 6. Bc4' },
  { eco: 'B22', name: "Sicilian Defense: Alapin Variation", moves: '1. e4 c5 2. c3 Nf6 3. e5 Nd5 4. d4 cxd4 5. Nf3 Nc6 6. cxd4 d6' },
  { eco: 'B22', name: "Sicilian Defense: Alapin (2...d5)", moves: '1. e4 c5 2. c3 d5 3. exd5 Qxd5 4. d4 Nf6 5. Nf3 e6' },
  { eco: 'B23', name: "Sicilian Defense: Closed", moves: '1. e4 c5 2. Nc3 Nc6 3. g3 g6 4. Bg2 Bg7 5. d3 d6 6. f4' },
  { eco: 'B23', name: "Sicilian Defense: Grand Prix Attack", moves: '1. e4 c5 2. Nc3 Nc6 3. f4 g6 4. Nf3 Bg7 5. Bb5 Nd4' },
  { eco: 'B30', name: "Sicilian Defense: Rossolimo", moves: '1. e4 c5 2. Nf3 Nc6 3. Bb5 g6 4. O-O Bg7 5. Re1 Nf6' },
  { eco: 'B32', name: "Sicilian Defense: Open", moves: '1. e4 c5 2. Nf3 Nc6 3. d4 cxd4 4. Nxd4 e5 5. Nb5 d6 6. N1c3 a6 7. Na3' },
  { eco: 'B33', name: "Sicilian Defense: Sveshnikov", moves: '1. e4 c5 2. Nf3 Nc6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 e5 6. Ndb5 d6 7. Bg5 a6 8. Na3 b5' },
  { eco: 'B35', name: "Sicilian Defense: Accelerated Dragon", moves: '1. e4 c5 2. Nf3 Nc6 3. d4 cxd4 4. Nxd4 g6 5. Nc3 Bg7 6. Be3 Nf6 7. Bc4 O-O' },
  { eco: 'B40', name: "Sicilian Defense: Pin / French", moves: '1. e4 c5 2. Nf3 e6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 Nc6' },
  { eco: 'B42', name: "Sicilian Defense: Kan Variation", moves: '1. e4 c5 2. Nf3 e6 3. d4 cxd4 4. Nxd4 a6 5. Bd3 Bc5 6. Nb3' },
  { eco: 'B45', name: "Sicilian Defense: Taimanov", moves: '1. e4 c5 2. Nf3 e6 3. d4 cxd4 4. Nxd4 Nc6 5. Nc3 Qc7 6. Be3 a6' },
  { eco: 'B50', name: "Sicilian Defense: Moscow Variation", moves: '1. e4 c5 2. Nf3 d6 3. Bb5+ Bd7 4. Bxd7+ Qxd7 5. O-O Nc6' },
  { eco: 'B70', name: "Sicilian Defense: Dragon Variation", moves: '1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 g6 6. Be3 Bg7 7. f3 O-O 8. Qd2 Nc6' },
  { eco: 'B80', name: "Sicilian Defense: Scheveningen", moves: '1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 e6 6. Be3 a6 7. f3' },
  { eco: 'B90', name: "Sicilian Defense: Najdorf Variation", moves: '1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. Be3 e5 7. Nb3 Be6 8. f3' },
  { eco: 'B92', name: "Sicilian Defense: Najdorf (6.Be2)", moves: '1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. Be2 e5 7. Nb3 Be7 8. O-O O-O' },
  { eco: 'B96', name: "Sicilian Defense: Najdorf (6.Bg5)", moves: '1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. Bg5 e6 7. f4 Be7 8. Qf3' },

  // C00–C99: Open Games & French
  { eco: 'C00', name: "French Defense", moves: '1. e4 e6 2. d4 d5 3. Nd2 Nf6 4. e5 Nfd7 5. Bd3 c5 6. c3 Nc6' },
  { eco: 'C01', name: "French Defense: Exchange Variation", moves: '1. e4 e6 2. d4 d5 3. exd5 exd5 4. Nf3 Nf6 5. Bd3 Bd6 6. O-O O-O' },
  { eco: 'C02', name: "French Defense: Advance Variation", moves: '1. e4 e6 2. d4 d5 3. e5 c5 4. c3 Nc6 5. Nf3 Qb6 6. a3' },
  { eco: 'C11', name: "French Defense: Classical", moves: '1. e4 e6 2. d4 d5 3. Nc3 Nf6 4. e5 Nfd7 5. f4 c5 6. Nf3 Nc6 7. Be3' },
  { eco: 'C15', name: "French Defense: Winawer", moves: '1. e4 e6 2. d4 d5 3. Nc3 Bb4 4. e5 c5 5. a3 Bxc3+ 6. bxc3 Ne7' },
  { eco: 'C20', name: "King's Pawn Game", moves: '1. e4 e5 2. d4 exd4 3. Qxd4 Nc6 4. Qe3 Nf6' },
  { eco: 'C23', name: "Bishop's Opening", moves: '1. e4 e5 2. Bc4 Nf6 3. d3 c6 4. Nf3 d5 5. Bb3' },
  { eco: 'C25', name: "Vienna Game", moves: '1. e4 e5 2. Nc3 Nf6 3. f4 d5 4. fxe5 Nxe4 5. Nf3' },
  { eco: 'C28', name: "Vienna Game: Max Lange", moves: '1. e4 e5 2. Nc3 Nc6 3. Bc4 Nf6 4. d3 Bb4 5. Nf3' },
  { eco: 'C30', name: "King's Gambit", moves: '1. e4 e5 2. f4 exf4 3. Nf3 d5 4. exd5 Nf6 5. Bc4' },
  { eco: 'C41', name: "Philidor Defense", moves: '1. e4 e5 2. Nf3 d6 3. d4 exd4 4. Nxd4 Nf6 5. Nc3 Be7' },
  { eco: 'C42', name: "Petrov's Defense", moves: '1. e4 e5 2. Nf3 Nf6 3. Nxe5 d6 4. Nf3 Nxe4 5. d4 d5 6. Bd3' },
  { eco: 'C44', name: "Scotch Game", moves: '1. e4 e5 2. Nf3 Nc6 3. d4 exd4 4. Nxd4 Nf6 5. Nxc6 bxc6 6. e5 Qe7' },
  { eco: 'C45', name: "Scotch Game: Classical", moves: '1. e4 e5 2. Nf3 Nc6 3. d4 exd4 4. Nxd4 Bc5 5. Be3 Qf6 6. c3 Nge7' },
  { eco: 'C46', name: "Three Knights Opening", moves: '1. e4 e5 2. Nf3 Nc6 3. Nc3 g6 4. d4 exd4 5. Nxd4 Bg7' },
  { eco: 'C47', name: "Four Knights Game", moves: '1. e4 e5 2. Nf3 Nc6 3. Nc3 Nf6 4. Bb5 Bb4 5. O-O O-O 6. d3 d6' },
  { eco: 'C47', name: "Four Knights: Scotch", moves: '1. e4 e5 2. Nf3 Nc6 3. Nc3 Nf6 4. d4 exd4 5. Nxd4 Bb4 6. Nxc6 bxc6 7. Bd3 d5' },
  { eco: 'C50', name: "Italian Game: Giuoco Pianissimo", moves: '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. d3 Nf6 5. c3 d6 6. O-O O-O 7. Bb3 a6' },
  { eco: 'C51', name: "Italian Game: Evans Gambit", moves: '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. b4 Bxb4 5. c3 Ba5 6. d4 exd4 7. O-O' },
  { eco: 'C53', name: "Italian Game: Giuoco Piano", moves: '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d4 exd4 6. cxd4 Bb4+ 7. Bd2 Bxd2+ 8. Nbxd2' },
  { eco: 'C55', name: "Italian Game: Two Knights Defense", moves: '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. d3 Bc5 5. c3 d6 6. O-O O-O' },
  { eco: 'C57', name: "Italian Game: Fried Liver / Knight Attack", moves: '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 d5 5. exd5 Na5 6. Bb5+ c6 7. dxc6 bxc6 8. Be2 h6' },
  { eco: 'C60', name: "Ruy Lopez", moves: '1. e4 e5 2. Nf3 Nc6 3. Bb5 d6 4. d4 Bd7 5. Nc3 Nf6' },
  { eco: 'C65', name: "Ruy Lopez: Berlin Defense", moves: '1. e4 e5 2. Nf3 Nc6 3. Bb5 Nf6 4. O-O Nxe4 5. d4 Nd6 6. Bxc6 dxc6 7. dxe5 Nf5' },
  { eco: 'C68', name: "Ruy Lopez: Exchange Variation", moves: '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Bxc6 dxc6 5. O-O f6 6. d4' },
  { eco: 'C70', name: "Ruy Lopez: Morphy Defense", moves: '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3' },
  { eco: 'C80', name: "Ruy Lopez: Open Variation", moves: '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Nxe4 6. d4 b5 7. Bb3 d5 8. dxe5 Be6' },
  { eco: 'C88', name: "Ruy Lopez: Closed (Anti-Marshall)", moves: '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 O-O 8. a4 Bb7' },

  // D00–D99: Closed Games & Semi-Closed
  { eco: 'D00', name: "Queen's Pawn Game", moves: '1. d4 d5 2. Nc3 Nf6 3. Bf4 c5 4. e3 Nc6' },
  { eco: 'D02', name: "London System", moves: '1. d4 d5 2. Bf4 Nf6 3. e3 e6 4. Nf3 c5 5. c3 Nc6 6. Nbd2 Bd6 7. Bg3 O-O' },
  { eco: 'D02', name: "London System (2.Nf3)", moves: '1. d4 d5 2. Nf3 Nf6 3. Bf4 c5 4. e3 Nc6 5. c3 e6 6. Nbd2' },
  { eco: 'D05', name: "Colle System", moves: '1. d4 d5 2. Nf3 Nf6 3. e3 e6 4. Bd3 c5 5. c3 Nc6 6. Nbd2' },
  { eco: 'D06', name: "Queen's Gambit", moves: '1. d4 d5 2. c4 Nf6 3. cxd5 Nxd5 4. Nf3' },
  { eco: 'D10', name: "Slav Defense", moves: '1. d4 d5 2. c4 c6 3. Nf3 Nf6 4. Nc3 dxc4 5. a4 Bf5 6. e3 e6 7. Bxc4 Bb4' },
  { eco: 'D13', name: "Slav Defense: Exchange Variation", moves: '1. d4 d5 2. c4 c6 3. cxd5 cxd5 4. Nc3 Nf6 5. Nf3 Nc6 6. Bf4 Bf5' },
  { eco: 'D20', name: "Queen's Gambit Accepted", moves: '1. d4 d5 2. c4 dxc4 3. Nf3 Nf6 4. e3 e6 5. Bxc4 c5 6. O-O a6' },
  { eco: 'D30', name: "Queen's Gambit Declined", moves: '1. d4 d5 2. c4 e6 3. Nf3 Nf6 4. Nc3 Be7 5. Bg5 O-O 6. e3 h6 7. Bh4' },
  { eco: 'D35', name: "Queen's Gambit Declined: Exchange", moves: '1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. cxd5 exd5 5. Bg5 c6 6. e3 Be7 7. Bd3' },
  { eco: 'D37', name: "Queen's Gambit Declined: 5.Bf4", moves: '1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Nf3 Be7 5. Bf4 O-O 6. e3 c5' },
  { eco: 'D43', name: "Semi-Slav Defense", moves: '1. d4 d5 2. c4 c6 3. Nf3 Nf6 4. Nc3 e6 5. Bg5 h6 6. Bh4 dxc4' },
  { eco: 'D45', name: "Semi-Slav Defense: Meran", moves: '1. d4 d5 2. c4 c6 3. Nf3 Nf6 4. Nc3 e6 5. e3 Nbd7 6. Bd3 dxc4 7. Bxc4 b5' },
  { eco: 'D85', name: "Grünfeld Defense: Exchange", moves: '1. d4 Nf6 2. c4 g6 3. Nc3 d5 4. cxd5 Nxd5 5. e4 Nxc3 6. bxc3 Bg7 7. Nf3 c5' },

  // E00–E99: Indian Defenses
  { eco: 'E04', name: "Catalan Opening: Open", moves: '1. d4 Nf6 2. c4 e6 3. g3 d5 4. Bg2 dxc4 5. Nf3 Be7 6. O-O O-O' },
  { eco: 'E06', name: "Catalan Opening: Closed", moves: '1. d4 Nf6 2. c4 e6 3. g3 d5 4. Bg2 Be7 5. Nf3 O-O 6. O-O dxc4' },
  { eco: 'E12', name: "Queen's Indian Defense", moves: '1. d4 Nf6 2. c4 e6 3. Nf3 b6 4. g3 Bb7 5. Bg2 Be7 6. O-O O-O' },
  { eco: 'E20', name: "Nimzo-Indian Defense", moves: '1. d4 Nf6 2. c4 e6 3. Nc3 Bb4 4. e3 O-O 5. Bd3 d5 6. Nf3 c5' },
  { eco: 'E32', name: "Nimzo-Indian Defense: Classical", moves: '1. d4 Nf6 2. c4 e6 3. Nc3 Bb4 4. Qc2 O-O 5. a3 Bxc3+ 6. Qxc3' },
  { eco: 'E60', name: "King's Indian Defense", moves: '1. d4 Nf6 2. c4 g6 3. Nc3 Bg7 4. e4 d6 5. Nf3 O-O 6. Be2 e5 7. O-O Nc6' },
  { eco: 'E76', name: "King's Indian Defense: Four Pawns Attack", moves: '1. d4 Nf6 2. c4 g6 3. Nc3 Bg7 4. e4 d6 5. f4 O-O 6. Nf3 c5 7. d5' },
  { eco: 'E80', name: "King's Indian Defense: Sämisch", moves: '1. d4 Nf6 2. c4 g6 3. Nc3 Bg7 4. e4 d6 5. f3 O-O 6. Be3 e5' },
];

interface BookIndexEntry {
  eco: string;
  name: string;
  nextMoves: Map<string, BookMoveOption>;
}

let builtIndex: Map<string, BookIndexEntry> | null = null;

function buildBookIndex(): Map<string, BookIndexEntry> {
  if (builtIndex) return builtIndex;
  const map = new Map<string, BookIndexEntry>();

  for (const def of ECO_LINES) {
    const pos = Chess.default();
    const tokens = def.moves
      .replace(/\d+\.\s*/g, '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);

    for (let tIdx = 0; tIdx < tokens.length; tIdx++) {
      const token = tokens[tIdx];
      const isLastToken = tIdx === tokens.length - 1;
      const fenBeforeKey = normalizeFenKey(makeFen(pos.toSetup()));
      const mv = parseSan(pos, token);
      if (!mv) break;
      const uci = makeUci(mv);
      const san = makeSanAndPlay(pos, mv);
      const fenAfterKey = normalizeFenKey(makeFen(pos.toSetup()));

      let beforeEntry = map.get(fenBeforeKey);
      if (!beforeEntry) {
        beforeEntry = { eco: def.eco, name: def.name, nextMoves: new Map() };
        map.set(fenBeforeKey, beforeEntry);
      }
      if (!beforeEntry.nextMoves.has(uci)) {
        beforeEntry.nextMoves.set(uci, {
          uci,
          san,
          openingName: def.name,
          source: 'eco',
        });
      }

      const existingAfter = map.get(fenAfterKey);
      if (!existingAfter) {
        map.set(fenAfterKey, { eco: def.eco, name: def.name, nextMoves: new Map() });
      } else if (isLastToken) {
        existingAfter.eco = def.eco;
        existingAfter.name = def.name;
      }
    }
  }

  builtIndex = map;
  return map;
}

export function lookupOfflineBook(fen: string): {
  isBookPosition: boolean;
  eco?: string;
  openingName?: string;
  nextMoves: BookMoveOption[];
} {
  const index = buildBookIndex();
  const key = normalizeFenKey(fen);
  const entry = index.get(key);
  if (!entry) {
    return { isBookPosition: false, nextMoves: [] };
  }
  return {
    isBookPosition: true,
    eco: entry.eco,
    openingName: entry.name,
    nextMoves: Array.from(entry.nextMoves.values()),
  };
}

export function isOfflineBookMove(fenBefore: string, moveUci: string): {
  isBook: boolean;
  eco?: string;
  openingName?: string;
  alternatives: BookMoveOption[];
} {
  const before = lookupOfflineBook(fenBefore);
  const matched = before.nextMoves.find((m) => m.uci === moveUci);
  if (matched) {
    return {
      isBook: true,
      eco: before.eco,
      openingName: matched.openingName || before.openingName,
      alternatives: before.nextMoves,
    };
  }
  return {
    isBook: false,
    eco: before.eco,
    openingName: before.openingName,
    alternatives: before.nextMoves,
  };
}

export interface LichessMasterGameRef {
  id: string;
  white: string;
  whiteRating?: number;
  black: string;
  blackRating?: number;
  year?: number;
  winner?: 'white' | 'black' | null;
}

export interface LichessExplorerResult {
  opening?: { eco: string; name: string };
  moves: BookMoveOption[];
  topGames?: LichessMasterGameRef[];
  white: number;
  draws: number;
  black: number;
  source: 'lichess-masters' | 'lichess-db';
}

const memoryExplorerCache = new Map<string, LichessExplorerResult>();

/**
 * Optional Lichess Opening Explorer lookup (Masters DB, with fallback to Lichess DB).
 * Gracefully returns null if offline or rate-limited; caller can also persist cache in IndexedDB.
 */
export async function fetchLichessExplorer(
  fen: string,
  cacheGet?: (key: string) => Promise<LichessExplorerResult | undefined>,
  cacheSet?: (key: string, val: LichessExplorerResult) => Promise<void>,
): Promise<LichessExplorerResult | null> {
  const key = normalizeFenKey(fen);
  if (memoryExplorerCache.has(key)) {
    return memoryExplorerCache.get(key)!;
  }
  if (cacheGet) {
    const cached = await cacheGet(key);
    if (cached) {
      memoryExplorerCache.set(key, cached);
      return cached;
    }
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const url = `https://explorer.lichess.ovh/masters?fen=${encodeURIComponent(fen)}&topGames=4&recentGames=0&moves=8`;
    const resp = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);

    if (!resp.ok) return null;
    const data = await resp.json();
    const total = (data.white || 0) + (data.draws || 0) + (data.black || 0);

    const parseTopGames = (rawGames: any[]): LichessMasterGameRef[] =>
      (rawGames || [])
        .filter((g) => g?.id && g?.white?.name && g?.black?.name)
        .slice(0, 4)
        .map((g) => ({
          id: String(g.id),
          white: String(g.white.name),
          whiteRating: typeof g.white.rating === 'number' ? g.white.rating : undefined,
          black: String(g.black.name),
          blackRating: typeof g.black.rating === 'number' ? g.black.rating : undefined,
          year: typeof g.year === 'number' ? g.year : undefined,
          winner: g.winner === 'white' || g.winner === 'black' ? g.winner : null,
        }));

    let result: LichessExplorerResult = {
      opening: data.opening ? { eco: data.opening.eco, name: data.opening.name } : undefined,
      white: data.white || 0,
      draws: data.draws || 0,
      black: data.black || 0,
      source: 'lichess-masters',
      topGames: parseTopGames(data.topGames),
      moves: (data.moves || []).map((m: any) => ({
        uci: m.uci,
        san: m.san,
        white: m.white,
        draws: m.draws,
        black: m.black,
        total: (m.white || 0) + (m.draws || 0) + (m.black || 0),
        openingName: m.opening?.name,
        source: 'lichess-masters' as const,
      })),
    };

    // If Masters DB has very few games (<5), supplement with Lichess club-level DB
    if (total < 5) {
      const c2 = new AbortController();
      const t2 = setTimeout(() => c2.abort(), 4500);
      const url2 = `https://explorer.lichess.ovh/lichess?fen=${encodeURIComponent(fen)}&ratings=1600,1800,2000,2200,2500&speeds=rapid,classical,blitz&topGames=0&recentGames=0&moves=8`;
      const resp2 = await fetch(url2, { signal: c2.signal });
      clearTimeout(t2);
      if (resp2.ok) {
        const d2 = await resp2.json();
        result = {
          opening: d2.opening || result.opening,
          white: d2.white || 0,
          draws: d2.draws || 0,
          black: d2.black || 0,
          source: 'lichess-db',
          moves: (d2.moves || []).map((m: any) => ({
            uci: m.uci,
            san: m.san,
            white: m.white,
            draws: m.draws,
            black: m.black,
            total: (m.white || 0) + (m.draws || 0) + (m.black || 0),
            openingName: m.opening?.name,
            source: 'lichess-db' as const,
          })),
        };
      }
    }

    memoryExplorerCache.set(key, result);
    if (cacheSet) {
      await cacheSet(key, result).catch(() => {});
    }
    return result;
  } catch {
    return null;
  }
}

/**
 * Fetch the full PGN of a Master Game from Lichess Masters Explorer so the user
 * can immediately study it in the Study PGNs workspace (with Guess the Move & Ask Coach Why).
 */
export async function fetchLichessMasterGamePgn(gameId: string): Promise<string | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const resp = await fetch(
      `https://explorer.lichess.ovh/masters/pgn/${encodeURIComponent(gameId)}`,
      { signal: controller.signal },
    );
    clearTimeout(timer);
    if (!resp.ok) return null;
    const text = (await resp.text()).trim();
    return text.length > 10 ? text : null;
  } catch {
    return null;
  }
}
