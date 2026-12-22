// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// What opening and saving a DOCX keeps, element by element of the vendored schema. Whatever
// this table leaves out must come through the save; what it lists must still be lost, so a
// fix has to take its entry out. docxAudit.ts makes the documents and compares the packages.
import { describe, expect, it } from 'vitest';
import { audit, casesOf, EXTRAS, PLACES, type Case, type Verdict } from '../docxAudit';

type Class =
  | 'equivalent' // written another way that says the same, or folded into the nearest value the model has
  | 'visible' // text or layout changes in the saved file
  | 'silent' // a setting is gone that nobody sees at once
  | 'rare' // old or seldom layout options
  | 'meaningless' // ids, caches, view state
  | 'untested'; // says nothing alone, so its case would compare nothing
/** Names as `element@attribute,attribute`; a bare element is the element itself. */
type Row = Partial<Record<Class, string>> | { onlyKept: string };

// A place with `onlyKept` loses all its properties but those.
const TABLE: Record<string, Row> = {
  rPr: {
    equivalent: 'szCs@val highlight@,val lang@eastAsia',
    visible: 'rFonts@hint shd@val,color lang@bidi',
    rare: 'cs oMath',
    meaningless: 'rPrChange',
  },
  'rPr:style': {
    equivalent: 'sz szCs@val highlight@,val u@val rtl cs',
    visible: 'rFonts@hint shd@val,color lang@bidi',
    rare: 'rStyle@,val eastAsianLayout@id oMath',
    meaningless: 'rPrChange lang@eastAsia', // probed with a western language
  },
  'rPr:tableStyle': {
    equivalent: 'szCs@val highlight@,val u@val rtl cs lang@eastAsia',
    visible: 'rFonts@hint shd@val,color lang@bidi',
    rare: 'rStyle@,val oMath',
    meaningless: 'rPrChange',
  },
  pPr: {
    equivalent: 'numPr pBdr tabs spacing@beforeLines,beforeAutospacing,afterLines,afterAutospacing ind@start,startChars,end,endChars jc@,val rPr',
    visible: 'suppressLineNumbers shd@val,color snapToGrid mirrorIndents textDirection@,val',
    rare: 'pBdr/bar@val,color,sz,space kinsoku wordWrap overflowPunct topLinePunct autoSpaceDE autoSpaceDN adjustRightInd suppressOverlap textAlignment@,val ' +
      'textboxTightWrap@,val',
    meaningless: 'divId@,val pPrChange',
    untested: 'tabs/tab@val,pos',
  },
  'pPr:style': {
    equivalent: 'numPr pBdr tabs spacing@beforeLines,beforeAutospacing,afterLines,afterAutospacing ind@start,startChars,end,endChars jc@,val',
    visible: 'suppressLineNumbers pBdr/between@val,color,sz,space shd@val,color snapToGrid ind@leftChars,rightChars,hangingChars,firstLineChars mirrorIndents ' +
      'textDirection@,val',
    silent: 'suppressAutoHyphens',
    rare: 'pStyle@,val pBdr/bar@val,color,sz,space kinsoku wordWrap overflowPunct topLinePunct autoSpaceDE autoSpaceDN adjustRightInd suppressOverlap ' +
      'textAlignment@,val textboxTightWrap@,val',
    meaningless: 'divId@,val pPrChange',
    untested: 'tabs/tab@val,pos',
  },
  'pPr:cell': {
    equivalent: 'pStyle@,val numPr pBdr tabs spacing@beforeLines,beforeAutospacing,afterLines,afterAutospacing ind@start,startChars,end,endChars jc@,val rPr',
    visible: 'suppressLineNumbers shd@val,color snapToGrid mirrorIndents textDirection@,val',
    rare: 'pBdr/bar@val,color,sz,space kinsoku wordWrap overflowPunct topLinePunct autoSpaceDE autoSpaceDN adjustRightInd suppressOverlap textAlignment@,val ' +
      'textboxTightWrap@,val sectPr',
    meaningless: 'divId@,val pPrChange',
    untested: 'tabs/tab@val,pos',
  },
  'pPr:note': {
    equivalent: 'pBdr tabs spacing@beforeLines,beforeAutospacing,afterLines,afterAutospacing ind@start,startChars,end,endChars,leftChars,rightChars,hangingChars,firstLineChars jc@,val rPr',
    visible: 'framePr@dropCap,lines,w,h,vSpace,hSpace,wrap,hAnchor,vAnchor,x,xAlign,y,yAlign,hRule,anchorLock numPr pBdr/between@val,color,sz,space shd@val,color ' +
      'suppressAutoHyphens snapToGrid mirrorIndents textDirection@,val',
    rare: 'pageBreakBefore suppressLineNumbers pBdr/bar@val,color,sz,space kinsoku wordWrap overflowPunct topLinePunct autoSpaceDE autoSpaceDN adjustRightInd ' +
      'suppressOverlap textAlignment@,val textboxTightWrap@,val outlineLvl@,val sectPr',
    meaningless: 'divId@,val pPrChange',
    untested: 'tabs/tab@val,pos',
  },
  // What it draws goes onto the cells' paragraphs.
  'pPr:tableStyle': {
    equivalent: 'pBdr tabs spacing@beforeLines,beforeAutospacing,afterLines,afterAutospacing,line ind@start,startChars,end,endChars jc@,val contextualSpacing',
    visible: 'suppressLineNumbers pBdr/between@val,color,sz,space shd@val,color snapToGrid ind@leftChars,rightChars,hangingChars,firstLineChars mirrorIndents ' +
      'textDirection@,val pageBreakBefore',
    silent: 'suppressAutoHyphens',
    rare: 'pStyle@,val numPr outlineLvl@,val pBdr/bar@val,color,sz,space kinsoku wordWrap overflowPunct topLinePunct autoSpaceDE autoSpaceDN adjustRightInd suppressOverlap ' +
      'textAlignment@,val textboxTightWrap@,val',
    meaningless: 'divId@,val pPrChange',
    untested: 'tabs/tab@val,pos',
  },
  tblPr: {
    equivalent: 'tblBorders/top@color,sz,space tblBorders/start@val,color,sz,space tblBorders/end@val,color,sz,space tblBorders/insideH@color,sz,space ' +
      'tblCellMar/start@w,type tblCellMar/end@w,type',
    visible: 'tblpPr@horzAnchor,tblpYSpec tblW@type tblCellSpacing@w,type tblInd@type shd@val,color,fill',
    silent: 'tblStyle@,val tblStyleRowBandSize@,val tblStyleColBandSize@,val tblLook@firstRow,lastRow,firstColumn,lastColumn,noHBand,noVBand,val ' +
      'tblPrChange@,author,date',
    rare: 'tblOverlap@,val tblCellMar/top@type',
    untested: 'tblPrChange/tblPr',
  },
  tblPrEx: {
    equivalent: 'tblBorders tblCellMar tblCellMar/top@type tblCellMar/start@type tblCellMar/end@type', // empty, or a kind without a width
    silent: 'tblLook@firstRow,lastRow,firstColumn,lastColumn,noHBand,noVBand,val tblPrExChange@,author,date',
    untested: 'tblPrExChange/tblPrEx',
  },
  trPr: {
    equivalent: 'wBefore@w,type wAfter@w,type', // written from the columns' widths
    silent: 'trPrChange@,author,date',
    meaningless: 'divId@,val',
    untested: 'trPrChange/trPr',
  },
  tcPr: {
    equivalent: 'vMerge@val tcBorders/start@val,color,sz,space tcBorders/end@val,color,sz,space tcBorders/top@space tcBorders/tl2br@space tcMar tcMar/start@w,type ' +
      'tcMar/end@w,type',
    visible: 'hMerge@val',
    silent: 'headers headers/header@,val cellIns@author,date cellDel@author,date tcPrChange@,author,date',
    rare: 'tcMar/top@type',
    meaningless: 'cellMerge@author,date,vMerge,vMergeOrig',
    untested: 'tcPrChange/tcPr',
  },
  'tcPr:style': { onlyKept: 'shd@fill' },
  tblStylePr: { onlyKept: '' },
  tbl: {
    equivalent: 'customXml@,element sdt sdt/sdtPr m:oMathPara m:oMath',
    silent: 'customXml@uri customXml/customXmlPr customXml/customXmlPr/placeholder@,val customXml/customXmlPr/attr@uri,name,val',
    meaningless: 'sdt/sdtEndPr sdt/sdtEndPr/rPr',
    untested: 'sdt/sdtContent',
  },
  tblGrid: {
    meaningless: 'tblGridChange',
    untested: 'tblGridChange/tblGrid',
  },
  tr: {
    equivalent: 'customXml@,element sdt sdt/sdtPr m:oMathPara m:oMath',
    silent: 'customXml@uri customXml/customXmlPr customXml/customXmlPr/placeholder@,val customXml/customXmlPr/attr@uri,name,val',
    meaningless: 'sdt/sdtEndPr sdt/sdtEndPr/rPr',
    untested: 'sdt/sdtContent',
  },
  tc: {
    equivalent: 'customXml@,element sdt sdt/sdtPr m:oMathPara m:oMath',
    visible: 'altChunk@,r:id altChunk/altChunkPr altChunk/altChunkPr/matchSrc',
    silent: 'customXml@uri customXml/customXmlPr customXml/customXmlPr/placeholder@,val customXml/customXmlPr/attr@uri,name,val',
    rare: 'tbl',
    meaningless: 'sdt/sdtEndPr sdt/sdtEndPr/rPr',
    untested: 'sdt/sdtContent',
  },
  sectPr: {
    equivalent: 'docGrid@linePitch',
    visible: 'footnotePr/numFmt@format footnotePr/numStart@,val endnotePr/pos@,val endnotePr/numFmt@val,format endnotePr/numStart@,val lnNumType@start ' +
      'pgNumType@fmt,chapStyle,chapSep noEndnote textDirection@,val',
    silent: 'headerReference@,r:id,type formProt printerSettings@,r:id sectPrChange@,author,date sectPrChange/sectPr',
    rare: 'footerReference@,r:id,type type@val pgSz@orient paperSrc@first,other vAlign@,val rtlGutter docGrid@charSpace',
    meaningless: 'pgSz@code',
  },
  body: {
    equivalent: 'customXml@,element sdt sdt/sdtPr m:oMathPara m:oMath',
    visible: 'altChunk@,r:id altChunk/altChunkPr altChunk/altChunkPr/matchSrc',
    silent: 'customXml@uri customXml/customXmlPr customXml/customXmlPr/placeholder@,val customXml/customXmlPr/attr@uri,name,val',
    rare: 'ins@,author,date del@,author,date',
    meaningless: 'sdt/sdtEndPr sdt/sdtEndPr/rPr',
    untested: 'sdt/sdtContent',
  },
  p: {
    equivalent: 'customXml@,element sdt sdt/sdtPr moveFrom@,author,date moveTo@,author,date m:oMathPara m:oMath fldSimple@fldLock',
    visible: 'subDoc@,r:id',
    silent: 'customXml@uri customXml/customXmlPr customXml/customXmlPr/placeholder@,val customXml/customXmlPr/attr@uri,name,val permStart@edGrp,ed ' +
      'hyperlink@,tgtFrame,tooltip,docLocation',
    rare: 'ins del',
    meaningless: 'smartTag@,uri,element smartTag/smartTagPr smartTag/smartTagPr/attr@uri,name,val sdt/sdtEndPr sdt/sdtEndPr/rPr proofErr@,type ' +
      'permStart@id,displacedByCustomXml,colFirst,colLast bookmarkStart@id,displacedByCustomXml,colFirst,colLast fldSimple@dirty hyperlink@history',
    untested: 'sdt/sdtContent',
  },
  r: {
    equivalent: 'br@type noBreakHyphen softHyphen sym@font,char cr',
    visible: 'br@clear contentPart@,r:id dayShort monthShort yearShort dayLong monthLong yearLong pgNum ptab@,alignment,relativeTo,leader',
    rare: 'annotationRef ruby',
    meaningless: 'ruby/rubyPr/dirty lastRenderedPageBreak',
    untested: 'ruby/rubyPr ruby/rubyPr/rubyAlign@,val ruby/rubyPr/hps@,val ruby/rubyPr/hpsRaise@,val ruby/rubyPr/hpsBaseText@,val ruby/rubyPr/lid@,val ruby/rt ' +
      'ruby/rubyBase',
  },
  sdtPr: {
    equivalent: 'rPr',
    silent: 'alias@,val tag@,val id lock@val placeholder temporary showingPlcHdr dataBinding@prefixMappings,xpath,storeItemID label@,val tabIndex@,val equation ' +
      'comboBox@,lastValue comboBox/listItem@displayText,value date@,fullDate date/dateFormat@,val date/lid date/storeMappedDataAs@val date/calendar@val ' +
      'docPartObj docPartObj/docPartGallery@,val docPartObj/docPartCategory@,val docPartObj/docPartUnique docPartList docPartList/docPartGallery@,val ' +
      'docPartList/docPartCategory@,val docPartList/docPartUnique dropDownList@,lastValue dropDownList/listItem@displayText,value picture richText ' +
      'text@multiLine citation group bibliography',
    meaningless: 'id@val date/lid@val',
    untested: 'placeholder/docPart@,val',
  },
  'sdtPr:run': {
    equivalent: 'rPr',
    silent: 'id lock@val placeholder temporary dataBinding@prefixMappings,xpath,storeItemID label@,val tabIndex@,val equation comboBox@lastValue date@fullDate ' +
      'date/storeMappedDataAs@val docPartObj docPartObj/docPartGallery@,val docPartObj/docPartCategory@,val docPartObj/docPartUnique docPartList ' +
      'docPartList/docPartGallery@,val docPartList/docPartCategory@,val docPartList/docPartUnique dropDownList@lastValue picture richText text@multiLine ' +
      'citation group bibliography',
    meaningless: 'id@val',
    untested: 'placeholder/docPart@,val',
  },
  ffData: {
    silent: 'label@,val tabIndex@,val enabled calcOnExit entryMacro@,val exitMacro@,val helpText@type statusText@type ddList/result@,val',
  },
  style: {
    equivalent: 'basedOn@,val',
    silent: 'aliases@,val link@,val autoRedefine hidden locked',
    meaningless: 'uiPriority@,val personal personalCompose personalReply rsid@,val',
    untested: 'name@,val',
  },
  styles: {
    meaningless: 'latentStyles@,defLockedState,defUIPriority,defSemiHidden,defUnhideWhenUsed,defQFormat,count ' +
      'latentStyles/lsdException@name,locked,uiPriority,semiHidden,unhideWhenUsed,qFormat',
  },
  lvl: {
    equivalent: 'lvlJc@,val isLgl',
    visible: 'numFmt@format lvlRestart@,val lvlPicBulletId@,val',
    rare: 'pStyle@,val suff@,val lvlText@val,null legacy@legacy,legacySpace,legacyIndent',
    untested: 'numFmt@val',
  },
  abstractNum: {
    equivalent: 'name@,val',
    silent: 'numStyleLink@,val',
    rare: 'multiLevelType@,val',
    meaningless: 'nsid@,val tmpl@,val',
  },
  numbering: {
    visible: 'numPicBullet numPicBullet/pict numPicBullet/pict/movie@,r:id numPicBullet/pict/control@name,shapeid,r:id numPicBullet/drawing ' +
      'numPicBullet/drawing/wp:anchor numPicBullet/drawing/wp:inline',
    meaningless: 'numPicBullet@numPicBulletId numIdMacAtCleanup@,val',
  },
  num: {
    equivalent: 'lvlOverride/startOverride@,val',
    visible: 'lvlOverride@,ilvl lvlOverride/lvl@,ilvl,tentative',
    meaningless: 'lvlOverride/lvl@tplc',
  },
  settings: {
    equivalent: 'endnotePr/endnote@,id',
    visible: 'strictFirstAndLastChars updateFields footnotePr/numFmt@format endnotePr/numFmt@format captions/caption@numFmt',
    silent: 'writeProtection@recommended,algorithmName,hashValue,saltValue,spinCount,cryptProviderType,cryptAlgorithmClass,cryptAlgorithmType,cryptAlgorithmSid,cryptSpinCount,cryptProvider,algIdExt,algIdExtSource,cryptProviderTypeExt,cryptProviderTypeExtSource,hash,salt ' +
      'removePersonalInformation removeDateAndTime embedTrueTypeFonts embedSystemFonts saveSubsetFonts hideSpellingErrors hideGrammaticalErrors formsDesign ' +
      'attachedTemplate@,r:id linkStyles documentType@,val mailMerge mailMerge/linkToQuery mailMerge/connectString@,val mailMerge/query@,val ' +
      'mailMerge/dataSource@,r:id mailMerge/headerSource@,r:id mailMerge/doNotSuppressBlankLines mailMerge/destination@,val mailMerge/addressFieldName@,val ' +
      'mailMerge/mailSubject@,val mailMerge/mailAsAttachment mailMerge/viewMergedData mailMerge/activeRecord@,val mailMerge/checkErrors@,val mailMerge/odso ' +
      'mailMerge/odso/udl@,val mailMerge/odso/table@,val mailMerge/odso/src@,r:id mailMerge/odso/colDelim@,val mailMerge/odso/type@,val mailMerge/odso/fHdr ' +
      'mailMerge/odso/fieldMapData mailMerge/odso/fieldMapData/type@,val mailMerge/odso/fieldMapData/name@,val mailMerge/odso/fieldMapData/mappedName@,val ' +
      'mailMerge/odso/fieldMapData/column@,val mailMerge/odso/fieldMapData/lid mailMerge/odso/fieldMapData/dynamicAddress mailMerge/odso/recipientData@,r:id ' +
      'revisionView@markup,comments,insDel,formatting,inkAnnotations doNotTrackMoves doNotTrackFormatting autoFormatOverride styleLockQFSet doNotShadeFormData ' +
      'alwaysMergeEmptyNamespace compat/compatSetting@name attachedSchema@,val ' +
      'clrSchemeMapping@bg1,t1,bg2,t2,accent1,accent2,accent3,accent4,accent5,accent6,hyperlink,followedHyperlink captions ' +
      'captions/caption@pos,chapNum,heading,noLabel,sep captions/autoCaptions readModeInkLockDown@,actualPg,w,h,fontSz',
    rare: 'doNotDisplayPageBoundaries printPostScriptOverText printFractionalCharacterWidth printFormsData saveFormsData alignBordersAndEdges gutterAtTop ' +
      'showEnvelope summaryLength@,val clickAndTypeStyle@,val drawingGridHorizontalSpacing@,val drawingGridVerticalSpacing@,val ' +
      'displayHorizontalDrawingGridEvery@,val displayVerticalDrawingGridEvery@,val doNotUseMarginsForDrawingGridOrigin drawingGridHorizontalOrigin@,val ' +
      'drawingGridVerticalOrigin@,val noLineBreaksAfter@,lang,val noLineBreaksBefore@,lang,val doNotValidateAgainstSchema ignoreMixedContent ' +
      'alwaysShowPlaceholderText useXSLTWhenSaving saveThroughXslt@r:id,solutionID showXMLTags hdrShapeDefaults footnotePr/footnote endnotePr/pos@,val ' +
      'compat/compatSetting@uri,val docVars m:mathPr doNotIncludeSubdocsInStats doNotAutoCompressPictures forceUpgrade shapeDefaults doNotEmbedSmartTags',
    meaningless: 'view@,val zoom@val,percent activeWritingStyle@lang,vendorID,dllVersion,nlCheck,checkStyle,appName proofState@spelling,grammar ' +
      'stylePaneFormatFilter@allStyles,customStyles,latentStyles,stylesInUse,headingStyles,numberingStyles,tableStyles,directFormattingOnRuns,directFormattingOnParagraphs,directFormattingOnNumbering,directFormattingOnTables,clearFormatting,top3HeadingStyles,visibleStyles,alternateStyleNames,val ' +
      'stylePaneSortMethod@,val mailMerge/odso/fieldMapData/lid@val savePreviewPicture saveInvalidXml doNotDemarcateInvalidXml saveXmlDataOnly ' +
      'footnotePr/footnote@id rsids rsids/rsidRoot@,val rsids/rsid@,val smartTagType@namespaceuri,name,url sl:schemaLibrary',
    untested: 'mailMerge/mainDocumentType@,val mailMerge/dataType@,val captions/caption@name captions/autoCaptions/autoCaption@,name,caption',
  },
  fonts: {
    silent: 'font@,name font/altName@,val font/panose1@,val font/charset@val,characterSet font/family@,val font/notTrueType font/pitch@,val ' +
      'font/sig@,usb0,usb1,usb2,usb3,csb0,csb1 font/embedRegular@r:id,fontKey,subsetted font/embedBold@r:id,fontKey,subsetted ' +
      'font/embedItalic@r:id,fontKey,subsetted font/embedBoldItalic@r:id,fontKey,subsetted',
  },
  footnotes: {
    equivalent: 'footnote',
    rare: 'footnote@type',
    meaningless: 'footnote@id',
  },
  comments: {
    rare: 'comment',
    meaningless: 'comment@id,date,initials',
  },
  extras: {
    equivalent: 'range/moveFrom w14/checkbox vml/rect vml/picture part/customXml',
    visible: 'picture/hidden picture/recolour picture/softEdge picture/geometry shape/patternFill shape/pictureFill shape/glow shape/bevel shape/columns ole/object ' +
      'part/theme',
    silent: 'range/perm picture/name w15/repeatingSection w15/sdtColor w15/collapsed part/glossary part/printerSettings part/themeColours part/appProperties',
    meaningless: 'part/webSettings w14/paraId part/people',
  },
};
/** Lost in every place alike: theme links (their colour or font stays), border effects, cached
 *  conditional formatting, save ids and the numbers of changes, which the export gives anew. */
const EVERYWHERE = /@theme|Theme$|@cstheme$|@(shadow|frame)$|cnfStyle|@rsid|(Change|ins|del|cellIns|cellDel|cellMerge|numberingChange|moveFrom|moveTo)@id$/;
/** The other sides of a border or a margin go as the top one does. */
const OTHER_SIDES = /(Borders|Bdr|Mar)\/(left|bottom|right|insideV|tr2bl)@(color|sz|space|w|type)$/;

// Where an attribute only counts with real properties of its own document.
const OWN = { 'rStyle@val': 'Char', 'pStyle@val': 'Custom', 'spacing@val': '15', 'numId@val': '1', 'ilvl@val': '1', 'position@val': '6', 'w@val': '80', 'kern@val': '28', 'fitText@val': '1400', 'tblStyle@val': 'TableGrid' };

const names = (list: string) => list.split(' ').filter(Boolean).flatMap((entry) => {
  const [el, attrs] = entry.split('@');
  return attrs === undefined ? [el] : attrs.split(',').map((a) => (a ? `${el}@${a}` : el));
});
const survives = (v: Verdict) => v.verdict === 'kept' || v.verdict === 'implied' || v.verdict === 'moved';

describe('DOCX open and save, element by element', () => {
  const places: [string, Case[]][] = [...PLACES.filter((p) => TABLE[p.id]).map((p): [string, Case[]] => [p.id, casesOf(p, OWN, false)]), ['extras', EXTRAS]];

  it('has a place for every row', () => {
    expect(Object.keys(TABLE).filter((id) => !places.some(([p]) => p === id))).toEqual([]);
  });

  it.each(places)('%s', async (id, cases) => {
    const row = TABLE[id];
    const only = 'onlyKept' in row ? new Set(names(row.onlyKept)) : null;
    const listed = new Map(only ? [] : Object.entries(row).flatMap(([c, list]) => names(list).map((n): [string, string] => [n, c])));
    const wrong: string[] = [];
    const seen = new Set<string>();
    for (const c of cases) {
      const name = id === 'extras' ? c.key : c.key.slice(id.length + 1).split('=')[0];
      if (EVERYWHERE.test(name) || OTHER_SIDES.test(name)) continue;
      const v = await audit(c);
      seen.add(name);
      const expected = only ? (only.has(name) ? 'kept' : 'lost') : listed.get(name) ?? 'kept';
      if (v.verdict === 'untested' ? expected === 'kept' && !only : expected === 'untested') wrong.push(`${name}: ${v.verdict}, listed as ${expected}`);
      else if (v.verdict !== 'untested' && survives(v) !== (expected === 'kept')) wrong.push(`${name}: ${v.verdict}, listed as ${expected}; ${v.missing.slice(0, 2).join(' ')}`);
    }
    expect(wrong).toEqual([]);
    expect([...only ?? listed.keys()].filter((n) => !seen.has(n))).toEqual([]);
  });
});
