/* Ukázková (veřejná) sada otázek. Rodinnou sadu si moderátor nahraje ze souboru v Nastavení. */
window.DEMO={
title:"Rodinný kvíz",
teams:["Hráč 1","Hráč 2","Hráč 3","Hráč 4"],
names:["Mamka","Taťka","Syn","Dcera","Zeť"],
pyr:[
["Které město je sídlem Moravskoslezského kraje?","Ostrava"],
["Do kterého moře ústí řeka Odra?","Do Baltského moře"],
["Jakou léčivou vodou jsou známé lázně Klimkovice?","Jodobromovou solankou"],
["Ve kterém roce se Polanka nad Odrou stala součástí Ostravy?","1976"],
["V jakém slohu byl postaven klimkovický zámek?","V renesančním (1578–1579)"],
["Kolik městských obvodů má Ostrava?","23"],
["Kdo složil Českou mši vánoční „Hej, mistře“?","Jakub Jan Ryba"],
["Ve kterém roce měla premiéru pohádka Tři oříšky pro Popelku?","1973"],
["Co uvidí ten, kdo na Štědrý den vydrží celý den nejíst?","Zlaté prasátko"],
["Kolik neděl má advent?","Čtyři"],
["Kterého dne má svátek Mikuláš?","6. prosince"],
["Jak se jmenuje nejvyšší hora Česka?","Sněžka (1603 m)"],
["Jak se jmenuje nejvyšší hora Moravskoslezských Beskyd?","Lysá hora (1323 m)"],
["Ve kterém městě se narodil básník Petr Bezruč?","V Opavě"],
["Ve kterém roce vznikla samostatná Česká republika?","1993"],
["Kdo byl prvním prezidentem České republiky?","Václav Havel"],
["S kolika státy sousedí Česko?","Se čtyřmi"],
["Která ostravská budova má nejvyšší radniční věž v Česku?","Nová radnice"],
["Jaké těsto se používá na vánočku?","Kynuté"],
["Který hrad dal postavit Karel IV. pro korunovační klenoty?","Karlštejn"],
["Jak se jmenuje slavná propast v Moravském krasu?","Macocha"],
["Který podnikatel proslavil Zlín výrobou obuvi?","Tomáš Baťa"],
["Jak se jmenuje hora s vysílačem a hotelem nad Libercem?","Ještěd"],
["Jaký bylinný likér se vyrábí v Karlových Varech?","Becherovka"]
],
yn:[
["Klimkovický zámek je gotický.","NE – je renesanční"],
["Lysá hora je vyšší než Sněžka.","NE"],
["Odra ústí do Severního moře.","NE – do Baltského"],
["Ostrava je třetím největším městem Česka.","ANO"],
["Česká mše vánoční začíná slovy „Hej, mistře“.","ANO"],
["Mikuláš má svátek na Štědrý den.","NE – 6. prosince"],
["Česko má včetně Prahy 14 krajů.","ANO"],
["Polanka byla samostatnou obcí až do roku 1990.","NE – do roku 1976"]
],
fast:[
["Hlavní město Itálie?","Řím"],["Kolik je 7 × 8?","56"],["Kdo napsal Babičku?","Božena Němcová"],["Nejvyšší hora Česka?","Sněžka"],["Kolik nohou má pavouk?","Osm"],
["Hlavní město Rakouska?","Vídeň"],["Kolik je 12 × 12?","144"],["Ve kterém městě je Karlův most?","V Praze"],["Kdo složil operu Rusalka?","Antonín Dvořák"],["Kolik hráčů má fotbalový tým na hřišti?","Jedenáct"],
["Kolik stran má šestiúhelník?","Šest"],["Hlavní město Německa?","Berlín"],["Kolik je 100 děleno 4?","25"],["Která planeta je nejblíž Slunci?","Merkur"],["Kolik kruhů má olympijská vlajka?","Pět"],
["Jakou barvu má smaragd?","Zelenou"],["Kolik krajů má Česko?","Čtrnáct"],["Kdo byl první československý prezident?","T. G. Masaryk"],["Nejdelší česká řeka?","Vltava"],["Hlavní město Maďarska?","Budapešť"],
["Kolik sekund má minuta?","Šedesát"],["Hlavní město Polska?","Varšava"],["Chemická značka zlata?","Au"],["Kolik strun mají housle?","Čtyři"],["Která ryba patří na štědrovečerní stůl?","Kapr"]
],
rounds:[
{name:"Víc, nebo míň?",items:[
 {t:"hilo",q:"Kolik ozdob visí na vánočním stromečku?",unit:"ks"},
 {t:"hilo",q:"Kolik druhů cukroví je letos na stole?",unit:"druhů"}
]},
{name:"Rodinný test",items:[
 {t:"abcd",q:"Které hlavní město je vzdušnou čarou nejblíž Ostravě?",o:["Praha","Bratislava","Vídeň","Varšava"],a:1},
 {t:"num",q:"Kolik metrů měří Sněžka?",a:1603,unit:"m"},
 {t:"who",q:"Kdo z nás dnes vstával nejdřív?"},
 {t:"order",q:"Seřaďte města od největšího podle počtu obyvatel.",items:["Praha","Brno","Ostrava","Plzeň"],a:["Praha","Brno","Ostrava","Plzeň"]}
]},
{name:"Velké rodinné odhalení",scored:false,items:[
 {t:"order",q:"Seřaďte nás podle toho, kdo letos snědl nejvíc cukroví."}
]}
]};
