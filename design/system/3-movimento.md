# Movimento

Ogni animazione risponde a un tocco, anche fatto su un altro dispositivo. Niente si muove da solo.

## Tasti

| Fase | Durata | Cosa succede |
|---|---|---|
| Affonda | 70 ms | rientra di 5px, mai sotto l'80%, si schiarisce del 22% |
| Torna su | 380 ms | supera la misura di al massimo il 9%, poi si assesta |

La profondità è in pixel, non in percentuale: un tasto piccolo si vede rientrare, una riga larga cede appena. Anche il tocco più veloce mostra l'affondo intero. Se il dito si sposta di 10px è uno scorrimento, e il tasto si rilascia.

## La spunta

1. La casella rientra al 70%, salta al 124%, si ferma al 100% (440 ms).
2. Dopo 100 ms il segno si disegna da sinistra (240 ms).
3. Un anello si allarga e svanisce (420 ms), partono otto scintille (400 ms).
4. Una luce attraversa la riga (520 ms).

Le abitudini da fare più volte al giorno hanno la casella a fette. Ogni fetta è una piccola spunta: la casella rientra al 74% e salta al 117%, il bordo luminoso della fetta avanza, supera di poco e torna (340 ms), tre scintille partono nella stessa direzione. L'ultima scatta in 110 ms e apre la festa completa.

Un'abitudine da fare più volte, una volta completa, torna a zero con un tocco: si riparte da lì. Non c'è un tasto −.

Togliere la spunta non ha festa: solo il tasto e il suono al contrario.

## Le righe che se ne vanno

- **Attività fatta**: la riga resta il tempo della festa, poi si chiude e quelle sotto salgono (220 ms). Mai uno scatto.
- **Attività con sottoattività**: si spuntano una a una dall'alto verso il basso, la prima dopo 200 ms, poi ogni 130 ms. Una lista lunga accelera, così la cascata resta sotto il secondo. Alla fine se ne va tutto il blocco insieme, più lento (460 ms).
- **Gruppi**: toccando il titolo si chiudono e si riaprono con lo stesso movimento, e la freccia gira con loro. Un gruppo chiuso resta chiuso.
- **Menu «ordina»**: resta aperto mentre si accendono e spengono le opzioni.

## Le righe che arrivano e quelle che si spostano

Le stesse nell'app, nel plugin e nel widget del telefono, da qualunque dispositivo arrivi la modifica.

- **Attività nuova**: si apre verso il basso e appare, mentre quelle sotto le fanno posto (220 ms). È la chiusura al contrario.
- **Attività che cambia posto** (data, priorità, fissata in alto, sotto un'altra): esce di lato, verso destra, per circa un terzo della riga, e svanisce (200 ms) mentre le altre chiudono il buco. Rientra nel posto nuovo dallo stesso lato, al contrario (220 ms, da 140 ms dopo l'inizio). In tutto 360 ms. Le sue sottoattività vanno con lei.
- **Trascinata a mano**: è già arrivata, non riparte.
- **Solo il nome cambiato**: la riga resta dov'è.
- Se la modifica viene da un pannello, le righe si muovono quando il pannello se n'è quasi andato.

## Pannelli dal basso, sul telefono

Una regola sola, nell'app e nel widget:

| | Entra | Esce |
|---|---|---|
| Sfondo | si scurisce sul posto fino al 50%, 220 ms | torna chiaro sul posto, 200 ms |
| Pannello | sale dal bordo, 340 ms, frenando | scende, 200 ms |

- Lo sfondo **non si sposta mai**: si muove solo il pannello.
- Angoli in alto da 22px, fondo `bg2` pieno, un filo da 1px sul bordo superiore.
- Si chiude toccando fuori o con il tasto indietro.
- Se il contenuto si aggiorna mentre è aperto, il pannello resta fermo.
- Unica eccezione: le opzioni del widget non scuriscono, perché dietro si vede l'effetto di ogni modifica.

Su PC gli stessi pannelli stanno al centro e salgono di 14px.

## Bad habit

Scene brevi, con peso e anticipazione. Toccare fa partire la scena in avanti, tornare indietro la riproduce **al contrario**.

- **Sigaretta**, 1560 ms: il pacchetto si abbassa, una sigaretta sale, si inclina e viene fumata obliqua. Non gira su se stessa.
- **Caffè**, 1680 ms: la tazza prende la rincorsa all'indietro, si slancia e si rovescia. Il caffè esce a sorsi, schizza, e la tazza si svuota davvero. Poi atterra di nuovo piena, senza scuotersi, e il vapore risale. Niente sottobicchiere.
- **Pillola**, 1200 ms: la pillola è spinta verso l'interno, il blister cede, lei esce e si ingrandisce. Il blister si vede solo in quel momento.

## Aloni

Rosso `#ff5046` quando indulgi, verde `#3cd278` quando torni indietro. Si accendono nel primo 10% della scena, restano fino al 45%, poi si spengono piano. Tingono l'icona e il fondo intorno.

## Vibrazione, solo sul telefono

| Gesto | Nell'app | Nel widget |
|---|---|---|
| Spunta | 14 ms, pausa 60, 8 ms | clic pieno e un tocco leggero dopo 70 ms |
| Un bad habit | 12 ms | un tocco leggero |

## Gesti

- Toccare un bad habit aggiunge uno, ovunque lo tocchi. I tasti − e + stanno a sinistra del numero, separati, 22px di faccia e 29 di area.
- Nell'app, scorrere un bad habit verso sinistra ne toglie uno. Sulla home del telefono no: quel gesto è del launcher.

## Movimento ridotto

Con «riduci movimento» attivo spariscono rimbalzi, scintille e scene. Restano stato, suono e vibrazione.

## Passare da una sezione all'altra

Le sezioni sul telefono sono pagine affiancate. Seguono il dito, con uno spazio di 28px tra l'una e l'altra, e la linguetta accesa scorre insieme a loro. Un gesto veloce, o un terzo dello schermo, basta a cambiare pagina; ai due estremi la pagina oppone resistenza e torna. Toccare una linguetta fa lo stesso percorso.
