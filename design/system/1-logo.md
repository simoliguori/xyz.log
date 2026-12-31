# Logo

Una X e una Y dentro una Z: due barre orizzontali e due diagonali che si incrociano, tagliate da un quadrato.

## Colori, sempre questi

| Parte | Colore |
|---|---|
| Barre della Z | `#6e76b9` pervinca |
| Diagonale «\\» | da `#a0a3d7` lavanda a `#5e639e` indaco |
| Diagonale «/» | `#767ebf`, `#6e76b9`, `#626aae` |

Sopra passa una luce unica, bianca al 42% in alto a sinistra e nera al 44% in basso a destra. L'ombra all'incrocio è simmetrica, 1,8 di sfocatura, nero al 33%.

**Il logo non segue l'accento**, su nessuna piattaforma e in nessuna schermata. Fa eccezione solo ciò che ricolora il sistema, come le icone a tema di Android.

## Il nome

«xyz.log» in Roboto Mono a peso normale, colore `text`, alla destra del logo. Nella barra: logo 18px e nome 15px su PC, logo 20px sul telefono, 8px di distanza. Il nome non prende mai l'accento.

## L'avvio

1. Fondo `bg`, vuoto. Nessun altro logo prima, nemmeno quello del sistema.
2. Il logo **si scrive** in 1220 ms, un tratto alla volta: basso destra, centro, alto sinistra, alto destra, basso sinistra, basso destra. Sotto compare il nome.
3. Il logo **vola** in alto a sinistra accanto al nome, 760 ms con `ease`, mentre l'interfaccia compare.
4. L'icona fissa prende il suo posto **nello stesso fotogramma**: una dissolvenza qui si vede come uno sfarfallio.

Succede solo alla prima configurazione, quando non c'è ancora niente di collegato. Dopo, l'app si apre subito sui contenuti; chi vuole l'animazione a ogni avvio la accende dalle impostazioni. Girare lo schermo non la ripete.
