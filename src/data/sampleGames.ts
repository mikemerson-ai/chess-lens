/**
 * Two starter sample PGNs loaded only when the user's IndexedDB is completely empty,
 * so the dashboard, clocks, move-time bars, turning points, and Study PGNs can be
 * experienced immediately (and deleted or replaced anytime).
 */

export const SAMPLE_MY_GAME_PGN = `[Event "Live Chess"]
[Site "Chess.com"]
[Date "2026.12.14"]
[Round "-"]
[White "gshshlslls"]
[Black "mikemerson"]
[Result "0-1"]
[WhiteElo "1265"]
[BlackElo "1349"]
[TimeControl "600"]
[ECO "B10"]
[Opening "Caro-Kann Defense: Hillbilly Attack"]

1. e4 {[%clk 0:09:53.3]} 1... c6 {[%clk 0:09:58.1]} 2. Bc4 {[%clk 0:09:41.7]} 2... d5 {[%clk 0:09:56.1]} 3. exd5 {[%clk 0:09:38.0]} 3... cxd5 {[%clk 0:09:47.7]} 4. Bb3 {[%clk 0:09:35.3]} 4... Nc6 {[%clk 0:09:43.9]} 5. Nf3 {[%clk 0:09:27.8]} 5... Bg4 {[%clk 0:09:39.9]} 6. Ba4 {[%clk 0:09:04.7]} 6... e6 {[%clk 0:09:30.7]} 7. O-O {[%clk 0:08:43.1]} 7... Nf6 {[%clk 0:09:21.8]} 8. d4 {[%clk 0:08:40.4]} 8... Be7 {[%clk 0:09:10.1]} 9. Bg5 {[%clk 0:08:34.0]} 9... O-O {[%clk 0:08:54.1]} 10. Qd3 {[%clk 0:08:21.2]} 10... Qb6 {[%clk 0:08:48.1]} 11. b3 {[%clk 0:08:08.4]} 11... Bxf3 {[%clk 0:08:19.3]} 12. Qxf3 {[%clk 0:08:05.4]} 12... Nxd4 {[%clk 0:08:10.5]} 13. Qe3 {[%clk 0:07:34.8]} 13... Rac8 {[%clk 0:07:37.2]} 14. c3 {[%clk 0:07:28.1]} 14... Nc2 {[%clk 0:07:28.5]} 15. Qxb6 {[%clk 0:07:10.4]} 15... axb6 {[%clk 0:07:22.1]} 16. Nd2 {[%clk 0:06:51.0]} 16... Nxa1 {[%clk 0:07:16.2]} 17. Rxa1 {[%clk 0:06:48.3]} 17... Rxc3 {[%clk 0:07:09.5]} 18. Nf3 {[%clk 0:06:30.2]} 18... Rfc8 {[%clk 0:06:59.0]} 19. h3 {[%clk 0:06:15.4]} 19... Rc1+ {[%clk 0:06:50.1]} 20. Rxc1 {[%clk 0:06:11.0]} 20... Rxc1+ {[%clk 0:06:48.8]} 21. Kh2 {[%clk 0:06:04.2]} 21... Bd6+ {[%clk 0:06:35.4]} 22. g3 {[%clk 0:05:56.8]} 22... Ne4 {[%clk 0:06:21.0]} 0-1`;

export const SAMPLE_STUDY_PGN = `[Event "Opera Game (Study Model)"]
[Site "Paris"]
[Date "1858.10.21"]
[White "Paul Morphy"]
[Black "Duke Karl / Count Isouard"]
[Result "1-0"]
[WhiteElo "2600"]
[BlackElo "1800"]
[ECO "C41"]
[Opening "Philidor Defense"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 {Pinning the knight, though 3... exd4 is more solid.} (3... exd4 4. Nxd4 Nf6 5. Nc3 Be7) 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 {Black develops but overlooks White's double threat on f7 and b7.} 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 {A famous piece sacrifice to rip open lines against the uncastled Black king!} cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ {Queen sacrifice forcing back-rank checkmate!} Nxb8 17. Rd8# 1-0`;
