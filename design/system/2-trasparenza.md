# Trasparenza

La trasparenza la decide l'utente. Il design garantisce che si legga comunque.

## PC

La finestra non ha sfondo. Ci sono tre strati, dal davanti:

| Strato | Opacità | Quando |
|---|---|---|
| Card | quella scelta, di partenza 95% | sempre |
| Vetro dietro le card | opacità delle card × 0,92 | solo col cursore sulla barra in alto |
| Desktop | si vede tra le card | sempre |

Il vetro è **appena** più trasparente delle card, così quello che c'è dietro non fa concorrenza al testo. Compare e scompare insieme alla barra, e resta finché il cursore è lì. Le card a riposo non hanno bordo: le stacca un'ombra a quattro strati.

## App sul telefono

Nessuna trasparenza: dietro non c'è niente. Fondo pieno e bordo da 1px attorno alle card.

## Widget sul telefono

Card `#1a1a1b` con un cursore da 0 a 100%, di partenza 20%. Quando la card si schiarisce, i colori tenui si avvicinano al bianco e il testo tiene un'ombra morbida, così resta leggibile su qualsiasi sfondo. Il widget principale e quello dei bad habit hanno la stessa trasparenza.

## Luci

Gli aloni rosso e verde sono sempre al 50%, uguali tra loro. La luce che attraversa una riga spuntata è l'accento chiaro al 26%.
