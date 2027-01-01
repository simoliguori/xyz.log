# xyz.log

Attività, abitudini e bad habit, scritti nelle tue note. Un cruscotto scuro, piccolo e silenzioso, che resta aperto sul desktop e sulla home del telefono tutto il giorno. Tutto il design serve a due cose: non disturbare quando non lo usi, dare soddisfazione quando lo tocchi.

## I cinque principi

1. **Neutro a riposo.** Antracite, grigi, niente bordi inutili. Il colore compare solo quando significa qualcosa: scaduto, priorità, limite superato.
2. **Ogni tocco risponde.** Il tasto affonda subito, poi torna su. Una spunta si vede, si sente e, sul telefono, si avverte nel dito.
3. **Morbido, non forte.** Suoni tondi e bassi, luci che si spengono piano, rimbalzi piccoli. Niente di acuto, niente di elastico da cartone animato.
4. **Lo stesso ovunque.** PC, app e widget usano le stesse icone, le stesse scene e gli stessi campioni audio. Cambia la dimensione, mai il carattere.
5. **Il logo non si adatta.** L'accento lo sceglie l'utente, i colori del logo no.

## Colore

Il fondo è `bg`, un antracite quasi nero senza blu. Ogni livello sale di un gradino solo: `bg`, `bg2`, `surface`. Il testo principale è `text`, tutto il resto è `muted`.

L'**accento** di partenza è neutro, `accent`. Riempie le caselle spuntate, la scheda attiva e il tasto +. Da lui derivano `accent-bright` (metà bianco) e `accent-soft` (40% sul fondo): se cambia l'accento si ricalcolano, non si scelgono a mano. L'utente può sceglierne un altro, e sul telefono il widget può averne uno diverso dall'app.

I colori di stato sono desaturati, tranne due: `glow-add` e `glow-remove`, che durano un secondo e possono permetterselo.

## Tipografia

Due caratteri. **Roboto Mono** per il nome e i titoli delle card, a peso normale. **Roboto** per tutto ciò che si legge. Il corpo su PC è 12px, nell'app sul telefono 14px. Le cifre dei conteggi hanno larghezza fissa, così non ballano quando cambiano. I titoli dei gruppi sono maiuscoli, 11px, spaziati.

## Icone

- **Tasti**: glifi di Symbols Nerd Font, una sola tinta, 14px su PC e 18px sul telefono.
- **Bad habit**: disegni al tratto in un quadrato di 512, tratto 14 per la sigaretta e 17 per caffè e pillola, estremità tonde. Si muovono quando li tocchi, vedi Movimento.
- **Di partenza**: un'abitudine senza icona ha `shapes`, tre forme semplici. Non dice niente di falso e si riconosce come «da scegliere».
- **Niente emoji** nell'interfaccia, solo se le sceglie l'utente per una sua abitudine.

## Spazio

Stretto dentro, largo fuori. Una riga occupa 22px, ma tra una card e l'altra ce ne sono 16. Sul telefono tutto cresce un po': righe da 34px, caselle da 20, testo da 14. I tasti salgono a 48px di altezza e le etichette compaiono solo quando dicono qualcosa: «Domani» sul tasto della data, non «Data».

## Voce

Frasi corte e concrete, minuscole dove possibile. Il nome è sempre **xyz.log**, minuscolo, anche a inizio frase. L'app non giudica: un bad habit in più è «+1», mai «hai sbagliato».

## Da non fare

- Bordi attorno alle card su PC: le stacca l'ombra. Il bordo resta solo nell'app sul telefono, dove non c'è un desktop dietro.
- Ruotare le icone su se stesse. Una rotazione deve avere una causa: la tazza si inclina perché il caffè esce.
- Note sopra i 900 Hz, o un click fuori dalle caselle da spuntare e dai bad habit.
- Un pannello che trascina con sé lo sfondo scuro.
- Un logo grigio, monocromatico o del colore dell'accento.
- Linee, sottobicchieri, riquadri decorativi attorno alle icone.
