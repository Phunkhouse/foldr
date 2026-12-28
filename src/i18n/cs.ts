import type { Dict } from './en'

const count = (n: number) => n.toLocaleString('cs-CZ')
const items = (n: number) => `${count(n)} ${n === 1 ? 'položka' : n >= 2 && n <= 4 ? 'položky' : 'položek'}`

export const cs: Dict = {
  locale: 'cs-CZ',
  today: 'Dnes',
  yesterday: 'Včera',
  leftPane: 'Levý panel',
  rightPane: 'Pravý panel',
  paneWidth: 'Šířka panelů',
  files: 'Soubory',
  items,
  selected: (chosen, total) => `Vybráno ${count(chosen)} z ${count(total)}`,
  loading: 'Načítání…',
  unavailable: 'Složka není dostupná',
  back: 'Zpět',
  forward: 'Vpřed',
  parent: 'Nadřazená složka',
  refresh: 'Obnovit',
  chooseDisk: 'Vybrat disk',
  editPath: 'Přejít na cestu',
  fullPath: 'Úplná cesta ke složce',
  name: 'Název',
  size: 'Velikost',
  modified: 'Změněno',
  opened: 'Naposledy otevřeno',
  created: 'Vytvořeno',
  added: 'Přidáno',
  tags: 'Štítky',
  sort: 'Seřadit',
  sortHeading: 'Seřadit podle',
  orders: {
    text: ['Od A do Z', 'Od Z do A'],
    size: ['Od největších', 'Od nejmenších'],
    date: ['Od nejnovějších', 'Od nejstarších'],
  },
  sortBy: (column, state) =>
    `Seřadit podle: ${column}${{ none: '', up: ', vzestupně', down: ', sestupně' }[state]}`,
  kinds: { folder: 'složka', package: 'balíček', file: 'soubor' },
  link: 'odkaz',
  emptyFolder: 'Složka je prázdná',
  onlyHidden: 'Složka obsahuje jen skryté položky',
  retry: 'Zkusit znovu',
  moveToTrash: 'Přesunout do koše',
  trashed: (n) => `Přesunuto do koše: ${items(n)}.`,
  notTrashed: (name, reason) => `Problém při přesunu položky „${name}“ do koše. ${reason}`,
  someNotTrashed: (failed, total, name, reason) =>
    `Problém při přesunu do koše u ${count(failed)} z ${count(total)} položek, například „${name}“. ${reason}`,
  copyTo: (folder) => `Kopírovat do: ${folder}`,
  moveTo: (folder) => `Přesunout do: ${folder}`,
  tabs: 'Karty',
  newTab: 'Nová karta',
  closeTab: 'Zavřít kartu',
  quoted: (name) => `„${name}“`,
  dropCopy: (what, folder) => `Kopírovat ${what} do: ${folder}`,
  dropMove: (what, folder) => `Přesunout ${what} do: ${folder}`,
  dropCopyHint: 'Podržením ⌘ přesunete',
  dropMoveHint: 'Uvolněním ⌘ zkopírujete',
  dropProblems: {
    same: 'Už je v této složce',
    itself: 'Složku nelze vložit do ní samotné',
    unavailable: 'Tato složka není dostupná',
  },
  readyToPaste: (n) => `Ve schránce: ${items(n)}. ⌘V zkopíruje obsah schránky do složky, ⌥⌘V ho přesune.`,
  working: (name, item, total, step) => {
    const verb = {
      copying: 'Kopírování',
      compressing: 'Vytváření',
      extracting: 'Rozbalování',
      checking: 'Kontrola',
      publishing: 'Kontrola',
      removing: 'Odstraňování originálu',
    }
    return `${verb[step]}: „${name}“${total > 1 ? ` (${count(item)} z ${count(total)})` : ''}`
  },
  preparing: {
    copy: 'Příprava kopírování…',
    move: 'Příprava přesunu…',
    duplicate: 'Příprava duplikování…',
    compress: 'Příprava komprimace…',
    extract: 'Příprava rozbalení…',
  },
  cancel: 'Zrušit',
  skip: 'Přeskočit',
  keepBoth: 'Ponechat obě',
  namesTaken: 'Názvy se už používají',
  nameTakenIn: (name, folder) => `Položka „${name}“ už ve složce ${folder} je.`,
  namesTakenIn: (taken, total, name, folder) =>
    `Ve složce ${folder} už se používá ${count(taken)} z ${count(total)} názvů, například „${name}“.`,
  nothingReplaced: 'Nic se nepřepíše.',
  reports: {
    copy: {
      done: (n, folder) => `Zkopírováno do složky ${folder}: ${items(n)}.`,
      stopped: (n, total) => `Kopírování bylo zrušeno. Zkopírováno: ${count(n)} z ${count(total)}.`,
      problem: (name, reason) => `Problém při kopírování položky „${name}“. ${reason}`,
      problems: (failed, total, name, reason) =>
        `Problém při kopírování ${count(failed)} z ${count(total)} položek, například „${name}“. ${reason}`,
    },
    move: {
      done: (n, folder) => `Přesunuto do složky ${folder}: ${items(n)}.`,
      stopped: (n, total) => `Přesun byl zrušen. Přesunuto: ${count(n)} z ${count(total)}.`,
      problem: (name, reason) => `Problém při přesunu položky „${name}“. ${reason}`,
      problems: (failed, total, name, reason) =>
        `Problém při přesunu ${count(failed)} z ${count(total)} položek, například „${name}“. ${reason}`,
    },
    duplicate: {
      done: (n, _, name) => (n === 1 ? `Vytvořeno: „${name}“.` : `Duplikováno: ${items(n)}.`),
      stopped: (n, total) => `Duplikování bylo zrušeno. Duplikováno: ${count(n)} z ${count(total)}.`,
      problem: (name, reason) => `Problém při duplikování položky „${name}“. ${reason}`,
      problems: (failed, total, name, reason) =>
        `Problém při duplikování ${count(failed)} z ${count(total)} položek, například „${name}“. ${reason}`,
    },
    compress: {
      done: (_, __, name) => `Vytvořeno: „${name}“.`,
      stopped: () => 'Komprimace byla zrušena. Archiv se nevytvořil.',
      problem: (name, reason) => `Problém při vytváření archivu „${name}“. ${reason}`,
      problems: (_, __, name, reason) => `Problém při vytváření archivu „${name}“. ${reason}`,
    },
    extract: {
      done: (_, __, name) => `Rozbaleno: „${name}“.`,
      stopped: () => 'Rozbalování bylo zrušeno. Nic se nerozbalilo.',
      problem: (name, reason) => `Problém při rozbalování archivu „${name}“. ${reason}`,
      problems: (_, __, name, reason) => `Problém při rozbalování archivu „${name}“. ${reason}`,
    },
  },
  archiveDetailsLost:
    'Archivy zip nedokážou uchovat některé podrobnosti, například štítky. U původních položek zůstaly.',
  extractDetailsLost: 'Některé podrobnosti, například štítky, se nerozbalily. V archivu zůstaly.',
  originalKept: (n, name, folder, reason) =>
    `Do složky ${folder} se zkopírovalo: ${n === 1 ? `„${name}“` : `${items(n)}, například „${name}“`}. Originál ale zůstal na svém místě. ${reason}`,
  partlyRemoved: 'Část obsahu originálu se už odstranila. Všechno je v kopii.',
  originalAside:
    'Originál nebo jeho část je ve skryté složce vedle původního místa. Foldr se na to zeptá při příštím otevření.',
  copySkipped: (n) => `Přeskočeno: ${items(n)}.`,
  copyNotStarted: (n) => `Nezahájeno: ${items(n)}.`,
  copyDetailsLost: 'Některé podrobnosti, například štítky nebo oprávnění, se nepodařilo zkopírovat.',
  copyLeftover:
    'Mohla tam zůstat skrytá složka s nedokončenou kopií. Foldr to zkontroluje při příštím otevření.',
  unfinished: (folders) =>
    `Foldr se při kopírování zastavil a nechal nedokončenou kopii ve skryté složce zde: ${folders.join(', ')}. Původní položky se nezměnily.`,
  originalsLeft: (folders) =>
    `Foldr po přesunu nedokončil odstranění originálu. Co z něj zbylo, je ve skryté složce zde: ${folders.join(', ')}. Nová kopie byla předtím zkontrolovaná.`,
  keep: 'Ponechat',
  unfinishedTrashed: 'Zbylé položky jsou v koši.',
  newFolder: 'Nová složka',
  newFolderName: 'Název nové složky',
  create: 'Vytvořit',
  newNameFor: (name) => `Nový název položky ${name}`,
  nowHidden: (name) => `Položka „${name}“ je skrytá, protože její název začíná tečkou.`,
  otherPath: 'Zadat jinou cestu',
  pairsUnchanged: 'Uložené dvojice zůstaly beze změny.',
  sidebar: 'Místa',
  showSidebarNames: 'Zobrazit názvy v postranním panelu',
  foldSidebar: 'Sbalit postranní panel na ikony',
  pairs: 'Dvojice',
  favorites: 'Oblíbené',
  locations: 'Umístění',
  home: 'Domů',
  freeSpace: (size) => `${size} volných`,
  otherPaneHint: '⌥ kliknutím se otevře v druhém panelu',
  pin: (name) => `Přidat „${name}“ do oblíbených`,
  alreadyInSidebar: (name) => `„${name}“ už v postranním panelu je`,
  unpin: (name) => `Odebrat „${name}“ z oblíbených`,
  eject: (name) => `Vysunout „${name}“`,
  ejected: (names) => {
    const all = names.map((name) => `„${name}“`)
    return `Teď můžete odpojit ${new Intl.ListFormat('cs').format(all)}.`
  },
  open: 'Otevřít',
  openInNewTab: 'Otevřít na nové kartě',
  openInOtherPane: 'Otevřít v druhém panelu',
  openWith: 'Otevřít v aplikaci',
  defaultApp: 'výchozí',
  otherApp: 'Jiná…',
  chooseApp: (name) => `Vyberte aplikaci pro otevření položky „${name}“.`,
  share: 'Sdílet…',
  getInfo: 'Informace',
  infoAbout: (name) => `Informace o položce „${name}“`,
  closeInfo: 'Zavřít informace',
  kind: 'Druh',
  kindOf: (kind, _, extension) =>
    kind === 'folder'
      ? 'Složka'
      : extension === 'APP'
        ? 'Aplikace'
        : extension
          ? `Soubor ${extension}`
          : 'Soubor',
  where: 'Umístění',
  showInFinder: 'Zobrazit ve Finderu',
  addToFavorites: 'Přidat do oblíbených',
  removeFromFavorites: 'Odebrat z oblíbených',
  rename: 'Přejmenovat',
  compress: (name) => `Komprimovat „${name}“`,
  compressAll: (n) => `Komprimovat ${items(n)}`,
  archiveName: 'Archiv',
  extract: 'Rozbalit',
  duplicate: 'Duplikovat',
  copy: 'Kopírovat',
  paste: 'Vložit',
  pasteInto: (folder) => `Vložit do složky „${folder}“`,
  copyPath: 'Kopírovat cestu',
  pathFormats: {
    terminal: 'Pro Terminál',
    full: 'Úplná cesta',
    url: 'URL',
    name: 'Název',
    windows: 'Windows',
  },
  pathCopied: 'Zkopírováno do schránky.',
  ejectDisk: 'Vysunout',
  replacePair: 'Nahradit otevřenými složkami',
  pairReplaced: (name, left, right) => `Dvojice „${name}“ teď otevírá složky ${left} a ${right}.`,
  removePair: 'Odebrat dvojici',
  pairRemoved: (name) => `Dvojice „${name}“ je odebraná. Její složky a soubory zůstaly na místě.`,
  savedPairs: 'Uložené dvojice',
  managePairs: 'Uložit a spravovat dvojice',
  newPair: 'Název nové dvojice',
  save: 'Uložit',
  willSave: (left, right) => `Uloží se: ${left} + ${right}.`,
  pairName: (name) => `Název dvojice ${name}`,
  moveEarlier: (name) => `Posunout ${name} dopředu`,
  moveLater: (name) => `Posunout ${name} dozadu`,
  deleteLabel: (name) => `Smazat ${name}`,
  delete: 'Smazat',
  confirmDelete: 'Potvrdit smazání',
  deleteNote: 'Smazáním dvojice se její složky ani soubory nesmažou.',
  pairSaved: (name) => `Dvojice „${name}“ je uložená.`,
  settings: 'Nastavení',
  appearance: 'Vzhled',
  themes: { system: 'Systém', light: 'Světlý', dark: 'Tmavý' },
  language: 'Jazyk',
  showHidden: 'Zobrazit skryté soubory',
  closeMessage: 'Zavřít zprávu',
  errors: {
    notFound: 'Složka neexistuje. Možná byla přesunuta, přejmenována nebo smazána.',
    noAccess:
      'Foldr nemá oprávnění tuto položku otevřít. Zkontrolujte oprávnění položky a sekci Soubory a složky v Nastavení systému.',
    notFolder: 'Tato cesta vede k souboru. Zadejte cestu ke složce.',
    diskOff: (disk) => `Disk „${disk}“ není připojený. Připojte ho a zkuste to znovu.`,
    invalidPath: 'Zadejte úplnou cestu, která začíná znakem / nebo ~/.',
    changed: 'Položka se změnila nebo už neexistuje. Seznam byl obnoven.',
    openFailed: 'macOS nemohl soubor otevřít. Pro tento typ souboru možná není k dispozici žádná aplikace.',
    nameRequired: 'Zadejte název.',
    nameInvalid: 'Tento název tu nelze použít. Název například nesmí obsahovat znak „/“.',
    nameTooLong: 'Název je příliš dlouhý.',
    nameTaken: 'V této složce už je položka se stejným názvem. Zvolte jiný.',
    notAllowed:
      'macOS tuto změnu nepovolil. Položka může být uzamčená nebo nemáte oprávnění tuto složku měnit.',
    readOnly: 'Disk je jen pro čtení, takže se nic nezměnilo.',
    renameUnsupported:
      'Na tomto disku Foldr nedokáže položky bezpečně přejmenovat, takže se nic nezměnilo. Toto omezení mají disky exFAT a FAT.',
    nothingToPaste: 'Ve schránce nejsou žádné soubory. Nejdřív je zkopírujte ve Foldru nebo Finderu.',
    clipboardFailed: 'Foldr nemohl použít schránku. Zkuste to znovu.',
    ejectFailed:
      'Disk se nepodařilo vysunout, takže ho ještě neodpojujte. Možná ho nebo jiný disk na stejném zařízení používá některá aplikace. Zavřete jejich soubory a zkuste to znovu.',
    pathNotSupported: 'Tuto složku nelze uložit, protože její cesta obsahuje nepodporované znaky.',
    saveFailed: 'Nastavení se nepodařilo uložit. Zkontrolujte volné místo na spouštěcím disku.',
    settingsLocked:
      'Foldr tuto změnu neuložil, protože nastavení nelze bezpečně přečíst nebo pochází z novější verze.',
    trashUnsupported: 'Tento disk nemá koš. Foldr nic nesmazal.',
    trashFailed: 'macOS nemohl použít koš. Foldr nic nesmazal.',
    whereUnknown: 'V této složce už není, ale macOS nesdělil, kde je. Zkontrolujte koš.',
    cancelled: 'Akce byla zrušena.',
    busy: 'Foldr ještě pracuje s jinými položkami. Počkejte, až skončí.',
    diskFull: 'Na disku není dost místa.',
    intoItself: 'Složku nelze zkopírovat ani přesunout do ní samotné.',
    specialItem: 'Je to nebo obsahuje něco, co nelze zkopírovat, například rouru nebo soket.',
    diskInside: 'V této složce je připojený další disk. Jeho obsah zkopírujte nebo přesuňte samostatně.',
    copyUnsupported:
      'Na tento disk Foldr nedokáže bezpečně kopírovat, takže se nic nezměnilo. Toto omezení mají disky exFAT a FAT.',
    moveUnsupported:
      'Na tento disk ani z něj Foldr nedokáže bezpečně přesouvat, takže se nic nezměnilo. Toto omezení mají disky exFAT a FAT.',
    sameFolder: 'Je to stejná složka, takže není co přesouvat.',
    detailsLost:
      'Druhý disk nedokáže uchovat štítky, data nebo jiné podrobnosti. Položku místo toho zkopírujte.',
    namesClash: 'Obsahuje názvy, které tento disk považuje za stejné, například „a“ a „A“.',
    copyDiffers: 'Kopie neodpovídala originálu, a proto ji Foldr odstranil. Zkuste to znovu.',
    archiveDamaged: 'Není to úplný archiv zip, nebo je poškozený. Nic se nerozbalilo.',
    archiveUnsupported:
      'Foldr nedokáže rozbalit archivy s heslem nebo ve zvláštním formátu. Otevřete ho v jiné aplikaci.',
    archiveUnsafe:
      'Archiv se pokouší uložit soubory mimo svou složku, což může být nebezpečné. Nic se nerozbalilo.',
    internal: 'Došlo k neočekávané chybě. Zkuste to znovu.',
  },
  notices: {
    recovered: (file) =>
      `Soubor ${file} byl poškozený, a proto Foldr obnovil poslední zálohu. Poslední změny mohou chybět. Pokud Foldr poškozený soubor našel, uložil jeho kopii.`,
    reset: (file) =>
      `Soubor ${file} byl poškozený a neměl použitelnou zálohu, a proto Foldr použil výchozí nastavení. Pokud poškozený soubor našel, uložil jeho kopii.`,
    locked: (file) =>
      `Soubor ${file} nelze bezpečně přečíst nebo pochází z novější verze Foldru. Foldr ho nepřepíše, takže se změny v něm neuloží.`,
  },
  access: {
    section: 'Přístup k souborům',
    title: 'Povolte Foldru přístup jednou',
    lead: 'Zapněte pro Foldr plný přístup k disku, aby se macOS nemusel ptát na každou chráněnou složku.',
    lostTitle: 'Foldr znovu potřebuje přístup',
    lostLead:
      'Plný přístup k disku byl dříve zapnutý, ale teď se zdá být vypnutý. Může se to stát, když ho vypnete, nebo po aktualizaci.',
    steps: [
      'Klikněte na Otevřít Nastavení systému. Pokud je to potřeba, vyberte Plný přístup k disku.',
      'Foldr v seznamu nejspíš ještě nebude. Klikněte pod seznamem na +, otevřete Aplikace a vyberte Foldr. Pokud už v seznamu je, zapněte ho. macOS může požádat o heslo.',
      'Pokud vás o to macOS požádá, Foldr ukončete a znovu otevřete.',
    ],
    riskTitle: 'Foldr tím získá přístup k velkému množství dat',
    risk: 'Patří sem data z aplikací Mail, Zprávy a Safari i zálohy Time Machine. macOS se nebude ptát, než Foldr tato data přečte nebo změní. Přístup můžete kdykoli vypnout.',
    narrow:
      'V systému macOS 27.3 nebo novějším možná budete moct místo toho vybrat jen určité složky. Foldr pak může dál ukazovat, že je plný přístup k disku vypnutý.',
    openSettings: 'Otevřít Nastavení systému',
    showApp: 'Zobrazit Foldr ve Finderu',
    check: 'Zkontrolovat znovu',
    notNow: 'Teď ne',
    stillOff:
      'Plný přístup k disku se stále zdá být vypnutý. Pokud jste ho právě zapnuli, Foldr ukončete a znovu otevřete.',
    unknown:
      'Foldr nedokáže zjistit, zda je plný přístup k disku zapnutý. Pokračovat můžete tlačítkem Teď ne.',
    states: {
      on: 'Plný přístup k disku je zapnutý.',
      off: 'Plný přístup k disku je vypnutý.',
      unknown: 'Foldr nedokáže zjistit, zda je plný přístup k disku zapnutý.',
    },
  },
  startFailed: 'Foldr se nepodařilo spustit. Ukončete ho a znovu otevřete.',
}
