---
title: Sätt upp en repeater
linkTitle: Repeater
description: Så sätter du upp en MeshCore-repeater för Värmland Mesh.
---

En repeater skickar vidare meddelanden mellan andra noder.
Den gör nätet större för alla.
Den står bäst på en hög plats med fri sikt, till exempel ett tak, en mast eller en kulle.
Okänt ord? Se [ordlistan](../ordlista/).

Instruktionerna bygger på [meshat.se](https://meshat.se/meshcore/satt-upp-egen-repeater/).

Vill du se statistik, grafer, upprepade meddelanden och ändra inställningar direkt via USB i webbläsaren? Öppna [Repeater Dashboard](../repeater-dashboard/).

{{% steps %}}

### Installera repeater-firmware

Flasha radion med firmware **Repeater**, se [Flasha firmware](../flasha/).
Kommandona nedan skriver du i flasherns **Console**.

### Radioinställningar

{{% radio-cmd %}}

### Byt admin-lösenord

Repeatern har lösenordet `password` från början.
Med det kan vem som helst i närheten logga in och ändra repeatern.
Byt till ett eget lösenord:

```text
password DittEgetLosenord
```

Spara lösenordet. Du behöver det för att logga in på repeatern från appen.

### Namn och position

Namnet följer formatet `SE[kommunkod]-[Plats]`.

```text
set name SE1780-Drottninggatan
set lat 59.3793
set lon 13.5036
```

Använd bara a–z, A–Z och siffror i namnet.
Å, ä och ö tar mer plats.
Namnet bör vara högst 22 tecken om noden även delar sin position.

Positionen anges med decimaler.
Du hittar den på till exempel [latlong.net](https://www.latlong.net).
Står repeatern hemma? Flytta positionen några hundra meter för att värna integriteten.

Kommunkoder i Värmland:

{{< kommuner >}}

### Duty cycle

Kontrollera duty cycle och sätt den till 10 %, vilket gäller för {{< radio "frequency" >}} MHz:

```text
get dutycycle
set dutycycle 10
```

### Antal bytes i identifierare
Detta är en inställning för att minimera risk för dubbletter i nätet, det underlättar också när man vill se vilken rutt meddelanden tar.  

```text
set path.hash.mode 2
```

### Region

Varje repeater behöver ha ställt in alla regioner som kan tänkas vilja användas i området.
Så här är vad en repeater i Karlstad behöver ställa in:

```text
region def eu|* europe|eu se se17 se1780
region allowf *
region save
```
`region allowf *` gör att standard trafik utan inställd region tillåts också.
Sätter du upp en repeater i Kil så byter du bara ut `se1780` mot `se1715`. 
Skulle en repeater stå på gränsen mellan två kommuner så användarna i båda kommunerna har nytta av den så kan man helt enkelt ställa in båda regionerna `se1780 se1715`.

Läs mer om regioner på [meshat.se](https://meshat.se/meshcore/regioner/).

För högt placerade repeatrar så behöver man justera inställningar beroende på hur många andra repeatrar den kan nå, läs mer på [meshat.se/meshcore/satt-upp-egen-repeater/](https://meshat.se/meshcore/satt-upp-egen-repeater/).

### Berätta för oss

Skriv på [Discord]({{< radio "discord" >}}) var din repeater står.
Då kan vi planera nätet tillsammans.

{{% /steps %}}
