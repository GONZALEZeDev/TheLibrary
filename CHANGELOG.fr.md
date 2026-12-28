# Journal des modifications

Les changements notables de TheLibrary, du plus récent au plus ancien. La version anglaise est
[CHANGELOG.md](CHANGELOG.md) ; quand l'app propose une mise à jour, elle en montre le résumé dans sa
langue.

Le format suit [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/) et les versions suivent le
[versionnage sémantique](https://semver.org/lang/fr/). Chaque version peut avoir les rubriques
Ajouts, Modifications, Corrections et Suppressions.

## [Unreleased]

## [0.4.1] - 2026-12-28

### Modifications

- Le code a été simplifié : des parties écrites plusieurs fois (lecture de la base de données, vérification des réponses de deadlock-api, messages d'erreur) n'existent plus qu'une fois. Cela ne change rien à l'utilisation de l'app.

### Corrections

- La comparaison d'une partie avec la communauté pouvait manquer : deadlock-api ne répondait plus à temps à deux de ses requêtes. L'app en envoie maintenant de plus légères, et les courbes au fil de la partie portent sur les 14 derniers jours au lieu de 30.
- Les chiffres des pages de counters, et la comparaison de l'onglet Achats, pouvaient manquer pour la même raison. L'app les attend maintenant plus longtemps.
- Deux lignes des fichiers de log pouvaient recopier le texte d'une erreur de validation. Elles ne donnent plus que le champ et le type de problème.

## [0.4.0] - 2026-12-27

### Ajouts

- L'onglet Paige ouvre une page pour contrer chaque héros : ce que fait le héros et les objets qui aident Paige, avec la fréquence à laquelle les joueurs à partir du rang Oracle les achètent contre lui. Un champ de recherche retrouve un héros.
- L'onglet Paige ouvre une page sur ce qui contre Paige : les objets que tes adversaires achètent pour lui répondre, ce que chacun lui fait, et comment t'adapter.
- Un onglet Remerciements nomme les joueurs qui ont aidé le projet par leur avis, leurs conseils ou en essayant l'app.

### Modifications

- Dans l'onglet Achats d'une partie, les conseils contre un ennemi sont maintenant les mêmes que sur la page des counters. Les objets contre ce héros viennent d'abord, puis ceux qui répondent à ce qu'il a fait dans la partie.

### Corrections

- Les taux d'achat de l'onglet Achats étaient environ 10 % trop hauts : un vrai 70 % s'affichait 78 %. Ils sont maintenant calculés sur le vrai nombre de parties.

## [0.3.0] - 2026-12-24

### Ajouts

- Le bloc Support d'une partie s'ouvre sur tes totaux de toute la partie : les soins et la protection apportés à tes alliés, bien séparés, et les soins empêchés.
- Le bloc Support montre aussi les dégâts de Captivating Read (plus tu en fais, plus tu as piégé d'ennemis dedans), et les dégâts et soins de Rallying Charge (plus d'ennemis étourdis, plus d'alliés soutenus), à côté de ce que tu fais d'habitude.
- Le bloc Support dit ta part dans les combats : combien de tes kills et assists ont été faits avec un allié à moins de 25 m, en escarmouche et en combat d'équipe. Ces nombres sont marqués « ≈ » car ce sont des estimations : le jeu ne dit pas à quels kills correspondent tes assists.
- Le détail d'un build montre l'ordre des compétences écrit par son auteur.
- L'onglet Dégâts et build d'une partie montre l'ordre dans lequel tu as débloqué et amélioré tes compétences, avec les temps.
- Les objets populaires de l'onglet Builds nomment la capacité dans laquelle ils sont le plus souvent imprégnés, avec sa part. Les autres choix s'affichent au survol de l'objet.

### Modifications

- Après la mise à jour, tes parties archivées sont analysées à nouveau une fois, en arrière-plan, pour ajouter ces chiffres.

### Corrections

- Le moteur de base de données passe à une version qui corrige une faille de sécurité de SQLite (CVE-2026-119375).

## [0.2.2] - 2026-12-17

### Ajouts

- L'onglet Builds nomme l'auteur de chaque build, et montre ses notes sur un objet en italique après « Note de l’auteur : ».
- Le tableau de bord liste les objets que tu achètes en premier le plus souvent dans chaque phase de tes 20 dernières parties analysées.

### Modifications

- Les forces et les faiblesses sont marquées partout par la flèche en zigzag de la boutique : montante en vert, descendante en rouge.
- Chaque page se charge dans un grand panneau centré dans sa colonne.
- Dans une partie, les forces et les achats tiennent dans un seul panneau aux titres courts.
- Les lignes neutres des tableaux du Bilan sont teintées, et leur en-tête est mis à part.
- La description d'un build est plus grande, sur un panneau en relief.
- Une partie s'ouvre plus vite : ses données sont lues une seule fois pour tous ses onglets, et le catalogue des objets n'est plus relu pour chacun.
- Le tableau de bord et le Bilan restent fluides pendant une synchronisation, au lieu d'être recalculés après chaque partie enregistrée.
- Les pages Builds, Achats et Bilan sont plus légères : la fiche d'un objet n'est dessinée qu'à son survol, et les images se chargent quand elles arrivent à l'écran.
- Les fichiers de log ne contiennent plus ton nom d'utilisateur Windows, ton identifiant de compte ni ton Steam id, si tu les joins à un signalement.
- L'installateur est un peu plus léger.

### Corrections

- Dans les dégâts d'une partie, « Knocked off Zipline » (une chute de tyrolienne) n'avait pas d'icône. Elle affiche maintenant l'icône de tyrolienne du jeu.

## [0.2.1] - 2026-12-15

### Ajouts

- Les objets du Bilan, et du tableau des dégâts d'une partie, montrent leur fiche complète au survol, comme dans l'onglet Builds.

### Modifications

- Dans l'onglet Morts et résistance du Bilan, tes objets de résistance se placent à droite, à côté de tes morts, quand la fenêtre est assez large.
- Les icônes des règles du jeu, à côté de la carte d'une partie, sont plus grandes.
- L'historique des objectifs écrit la couleur de chaque lane en toutes lettres, dans cette couleur et dans la langue de l'app, au lieu d'un point.

### Corrections

- Les pistes et la légende sous la carte d'une partie pouvaient afficher des carrés et des ronds au lieu des icônes des Guardians, des Walkers et du Mid Boss. Elles affichent maintenant les mêmes icônes que la carte.

## [0.2.0] - 2026-12-14

### Ajouts

- Un bloc Support dans l'onglet Analyse d'une partie. Phase par phase, il montre tes dégâts aux héros (et à tes adversaires de lane en début de partie) et les soins et barrières que tu as donnés, à tes alliés et à toi-même, comparés aux joueurs de Paige du palier au-dessus du tien.
- Un onglet Achats dans chaque partie. Il nomme les ennemis qui ont pesé sur la partie (un carry que personne n'a géré, un tank inarrêtable, un soutien ennemi) et les objets qui leur répondent : les contre-objets que les joueurs de Paige prennent face à ce héros, mais aussi l'anti-soin, la réduction de résistances ou les résistances selon ce que l'ennemi a fait. Pour chacun, il dit si tu l'as acheté à temps, en retard, pas du tout, ou si un allié l'avait déjà. Il montre aussi les objets clés de ton style, comparés aux joueurs qui ont construit comme toi, tes choix personnels et tes achats sur un axe du temps. Ce sont des pistes à considérer, pas des règles.
- Les objets des onglets Achats et Dégâts et build montrent leur fiche complète au survol, comme dans l'onglet Builds.

### Modifications

- La ligne des forces et faiblesses et celle des achats, dans l'onglet Analyse, sont alignées et plus lisibles.
- La comparaison de tes achats avec la communauté n'échoue plus sur les délais de deadlock-api, et l'onglet Achats dit quand elle est encore en route.
- Après la mise à jour, tes parties archivées sont analysées à nouveau une fois, en arrière-plan, pour ajouter les chiffres de soutien.

## [0.1.9] - 2026-12-08

### Ajouts

- Un onglet Builds. Il montre les objets les plus achetés sur Paige ces 7 derniers jours, rangés comme la page des objets populaires du jeu, et ses 5 builds les plus joués. Chaque build s'ouvre sur son contenu complet : ses catégories, les optionnelles, la compétence à imprégner et les notes de l'auteur. Chaque objet montre sa fiche complète au survol.

### Modifications

- Les catalogues d'objets sont téléchargés à nouveau dès la sortie d'une nouvelle version du jeu, au lieu d'attendre la fin de leur semaine.

### Corrections

- Les bibliothèques avec lesquelles l'app est construite sont à jour, dont une (`serde_json`) avec un correctif de sécurité.

## [0.1.8] - 2026-12-01

### Modifications

- La page que le navigateur affiche après la connexion à Steam prend l'apparence de l'app (son fond sombre, son logo, ses polices et ses couleurs), avec le texte centré.

### Corrections

- À la première ouverture de l'onglet Paige après un lancement, l'onglet indique qu'il charge jusqu'à l'arrivée de ses valeurs du jour, au lieu d'afficher un instant les anciennes.

## [0.1.7] - 2026-11-27

### Corrections

- L'onglet Paige pouvait afficher ses valeurs d'avant un patch du jeu pendant une semaine. Il les télécharge maintenant une fois à chaque lancement de l'app, et affiche les nouvelles dès qu'elles arrivent.

## [0.1.6] - 2026-11-27

### Modifications

- Les icônes des objectifs et du Mid Boss sont plus grandes sur la carte du replay de la partie.
- Une partie s'ouvre une fois tous ses onglets prêts (son replay construit, la comparaison avec ton rang téléchargée), pour que rien ne se remplisse après le panneau de chargement, quel que soit le temps de ses téléchargements.
- Quand l'app télécharge plusieurs catalogues du jeu à la fois (héros, objets, rangs, carte), chacun attend son tour dans le budget de requêtes de deadlock-api au lieu d'être abandonné.

### Corrections

- Les bibliothèques avec lesquelles l'app est construite sont à jour, dont deux (`url` et `cookie`) avec un correctif de sécurité.

## [0.1.5] - 2026-11-16

### Modifications

- Le replay de la partie est plus fluide et sollicite moins le processeur : la carte et ses pistes sont redessinées une fois par seconde de partie au lieu de chaque image.
- Une synchronisation n'enregistre que les parties qui ont changé, ce qui l'accélère sur un long historique, et la partie ouverte ne relit plus son archive chaque fois que le détail d'une partie arrive.
- L'app et son installeur sont plus légers : le programme est optimisé d'un seul bloc et les polices ne gardent que les caractères latins.

### Corrections

- Une archive de partie que cette version de l'app ne sait pas lire est gardée sur le PC au-delà des 90 jours au lieu d'être supprimée au démarrage ; la page de la partie le signale, et une prochaine version pourra peut-être la relire.
- Quand tu reviens sur une fenêtre réduite ou masquée pendant un replay, le replay reprend où il en était au lieu de sauter en avant.

## [0.1.4] - 2026-11-14

### Ajouts

- Le replay de la partie montre les 12 joueurs dans une bande au-dessus de la carte, avec leur vie ou les secondes avant leur réapparition.
- Un fil des cinq derniers événements (morts avec leur tueur, objectifs perdus, le Mid Boss et l'équipe qui a pris le Rejuvenator), un historique fixe des objectifs détruits avec la couleur de leur lane, et un rappel des timings du jeu.
- Une légende sous les pistes du replay. Chaque type d'événement a une seule icône (celle de l'objectif, le Mid Boss, une tête de mort pour les morts) dont la couleur indique l'équipe, et la carte montre les objectifs sous forme d'icônes à la couleur de leur équipe ainsi que l'icône officielle du Mid Boss.

### Modifications

- Le replay utilise les équipes du jeu, Hidden King et Archmother, avec leurs couleurs et leurs logos, sur la carte et tout autour.
- La barre de temps et ses pistes sont juste sous les deux équipes : on pilote le replay sans faire défiler la page ; les équipes sont centrées.
- Les événements sous la barre de temps sont répartis en trois pistes titrées (objectifs, Mid Boss, morts), séparées par un liseré et qui ne chevauchent plus leurs titres.

### Suppressions

- Le panneau « À mm:ss » du replay, remplacé par le fil des événements et la bande des joueurs.
- La ligne « Calendrier du jeu » sous la barre de temps ; ses timings sont maintenant dans le rappel des règles.

## [0.1.3] - 2026-11-13

### Ajouts

- Un replay de la partie sur la carte, dans l'onglet Chronologie : les 12 héros se déplacent seconde par seconde avec les objectifs, sous une barre de lecture, à côté d'un panneau « À mm:ss » qui liste les objectifs détruits et les joueurs morts, et des événements de la partie.

### Modifications

- Le résumé du Bilan place tes points faibles et tes points forts côte à côte quand la fenêtre est large.
- La liste des parties alterne le fond de ses lignes : chaque partie se lit d'un seul trait.
- L'ouverture d'une partie ou du Bilan passe par une courte étape « Analyse… » avant la page, même quand les données sont déjà là ; revenir en arrière la saute, pour retrouver la page là où tu l'avais laissée.
- Pendant une synchronisation, une partie dont le détail est encore attendu ne peut pas être ouverte : sa ligne indique « En cours… » jusqu'à ce que la synchronisation l'ait archivée.

### Suppressions

- Les parties Street Brawl : l'app ne les télécharge plus et supprime celles qu'elle avait enregistrées.

## [0.1.2] - 2026-11-02

### Ajouts

- Une page Paige : son illustration, ses mots-clés, toutes ses statistiques avec ce que chaque niveau ajoute, son arme et ses quatre compétences. Clique sur une compétence pour voir son détail et activer ou désactiver ses paliers d'amélioration (1, 2 et 5 points) pour voir ce qu'ils changent, y compris les délais que le jeu n'affiche pas.

### Modifications

- L'interface utilise les polices Alegreya, plus proches de l'aspect du jeu.

## [0.1.1] - 2026-10-28

### Modifications

- Réglages → Stockage : pendant que l'app vérifie ce qu'une limite plus basse supprimerait, une ligne « Vérification… » s'affiche à côté de la limite.

## [0.1.0] - 2026-10-28

Première bêta publique.

### Ajouts

- Liaison de ton compte Steam dans ton navigateur ; TheLibrary ne voit jamais ton mot de passe.
- Ton historique de parties de Deadlock, synchronisé depuis deadlock-api.com au démarrage, toutes les 13 minutes et à la demande.
- Le détail de tes parties de Paige des 90 derniers jours, gardé sur ton PC.
- Une page par partie avec tes points forts et tes points faibles comparés aux joueurs de Paige de ton rang et à tes habitudes, tes dégâts par source, ton build final, les 12 joueurs et la chronologie de la partie.
- Un bilan de tes 20 dernières parties : les points faibles et forts qui reviennent, tes morts par phase et le moment où tu achètes tes objets de résistance.
- Un tableau de bord sur tes dernières parties et un historique des parties avec des filtres.
- Des réglages : compte, synchronisation, limite de stockage, langue, diagnostic.
- Une interface en français et en anglais.
- Les mises à jour dans l'app : TheLibrary te dit au démarrage qu'une nouvelle version est sortie, et l'installe quand tu le choisis.
