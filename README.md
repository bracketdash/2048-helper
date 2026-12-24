# 2048 Helper

1. Go here: https://bracketdash.github.io/2048-helper/
2. Put in the board from your game: tap a square, then its tile. It moves on to the next square by itself. With a keyboard, type the numbers and move with the arrow keys. Tap Done.
3. See the best way to slide, with a line saying why, and what to expect from each of the four directions: the tiles it makes, the points, the squares left free, whether your biggest tile keeps its corner, and the odds of lasting another 100 slides and of making your next big tile.
4. Slide in your game, then do the same here: tap the button or a direction, swipe the board, or press an arrow key.
5. Tap the square where the new tile landed. It's a 2 unless you pick 4 first. Then the next best slide shows.
6. Undo takes back a slide or a tile, and Edit lets you fix anything.
7. No game of your own? Tap *Randomize* for a new board to play on from, right here. Each one is made up on the spot: a big tile and a handful of smaller ones in any old place, checked so it's never hopeless. *Add new tiles for me* puts in each new tile by itself, and *Auto*, beside the suggested slide, keeps making the best one until you stop it. The arrow at the top right makes it go faster.

## How it works

It looks ahead at every direction, every square a new tile could land on (a 2 nine times in ten, a 4 otherwise), every reply, and so on, and averages what it finds, usually 4 to 8 slides ahead. It judges the boards at the end of each line by their rows and columns: empty squares, pairs, and tiles that run in order, which is what keeps the big ones in a corner. The weights for that are the well-known ones from [nneonneo's 2048 AI](https://github.com/nneonneo/2048-ai). Playing by itself with a hundredth of a second for each slide, it made 4096 in all nine of its test games, and 8192 in seven.

The odds come from somewhere else: 600 quick games for each direction, played on for up to 100 slides. Those games look only one tile ahead, so careful play does a bit better than they say, and a gap of a few percent between two directions is luck. The pick itself comes from the deeper look.

It can't see which square the game will choose for the next tile, only the chances. Tiles go up to 32768, and two of those won't join.

## Built with

[Playset](https://bracketdash.github.io/playset/) draws the page: its stylesheet, the choice of new tile, the help window and the light / dark / system switch, and its utils plugin moves the arrow keys around the board. It loads from jsDelivr, so the folder is just the page, `app.js` (the page's code), `game.js` (the rules, the search and the odds) and `styles.css`. Open `index.html` straight from disk, or see it live.

Tests: `npm install`, then `npm test`. `tests/game.test.js` checks the slides, compares the search with the same one written the slow, plain way, plays whole games to 2048, checks that random boards can be played, and checks the odds and the words about each direction. `tests/page.test.js` checks that `index.html` asks for the newest copy of each file. Run `npm run stamp` after changing one, so nobody's browser mixes the new page with an old file it had saved.
