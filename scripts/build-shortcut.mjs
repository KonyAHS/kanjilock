// Builds public/KanjiLock.unsigned.shortcut: a single Shortcut that handles both jobs.
//
//   With input (KanjiLock runs it via shortcuts://run-shortcut?...&text=2026-11-29 15:30:00):
//     saves the "unlocked until" date to Shortcuts/kanjilock.txt.
//   Without input (the "App is opened" automation runs it):
//     reads that date; if it's missing or in the past, goes to the Home Screen.
//
// iOS only imports signed shortcuts, so this also signs it with RoutineHub's HubSign service
// and writes public/KanjiLock.shortcut. Pass --no-sign to skip. On a Mac you can sign it yourself:
//   shortcuts sign --mode anyone --input public/KanjiLock.unsigned.shortcut --output public/KanjiLock.shortcut
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const FILE = 'kanjilock.txt';
const uuid = () => randomUUID().toUpperCase();

// ---- references ----
const att = (value) => ({ Value: value, WFSerializationType: 'WFTextTokenAttachment' });
const output = (a, name) => ({ Type: 'ActionOutput', OutputUUID: a.WFWorkflowActionParameters.UUID, OutputName: name });
const SHORTCUT_INPUT = { Type: 'ExtensionInput' };
const CURRENT_DATE = { Type: 'CurrentDate' };
const text = (s) => ({ Value: { string: s, attachmentsByRange: {} }, WFSerializationType: 'WFTextTokenString' });
// Date fields are text fields: a variable goes in as a one-character token string.
const token = (value) => ({ Value: { string: '￼', attachmentsByRange: { '{0, 1}': value } }, WFSerializationType: 'WFTextTokenString' });

// ---- actions ----
const act = (id, params = {}, withUUID = false) => {
  const p = { ...params };
  if (withUUID) p.UUID = uuid();
  return { WFWorkflowActionIdentifier: `is.workflow.actions.${id}`, WFWorkflowActionParameters: p };
};
const P = (a) => a.WFWorkflowActionParameters;

function ifBlock(input, condition, extra, thenActions, elseActions) {
  const group = uuid();
  const out = [
    act('conditional', { GroupingIdentifier: group, WFControlFlowMode: 0, WFCondition: condition, WFInput: { Type: 'Variable', Variable: att(input) }, ...extra }),
    ...thenActions,
  ];
  if (elseActions) out.push(act('conditional', { GroupingIdentifier: group, WFControlFlowMode: 1 }), ...elseActions);
  out.push(act('conditional', { GroupingIdentifier: group, WFControlFlowMode: 2 }));
  return out;
}

const HAS_VALUE = 100;
const NO_VALUE = 101;
const GREATER_THAN = 2;

// On My iPhone → Shortcuts. Both file actions need it spelled out or Get File can't find the folder.
const FOLDER = {
  fileLocation: {
    WFFileLocationType: 'LocalStorage',
    fileProviderDomainID: 'com.apple.FileProvider.LocalStorage',
    relativeSubpath: 'Shortcuts',
  },
  filename: 'Shortcuts',
  displayName: 'Shortcuts',
};

const save = act('documentpicker.save', {
  WFFolder: FOLDER,
  WFInput: att(SHORTCUT_INPUT),
  WFAskWhereToSave: false,
  WFSaveFileOverwrite: true,
  WFFileDestinationPath: FILE,
});

const getFile = act('documentpicker.open', { WFFile: FOLDER, WFGetFilePath: FILE, WFFileErrorIfNotFound: false, WFShowFilePicker: false }, true);
const getDates = act('detect.date', {}, true);
P(getDates).WFInput = att(output(getFile, 'File'));
const since = act('gettimebetweendates', { WFTimeUntilUnit: 'Seconds' }, true);
P(since).WFTimeUntilFromDate = token(output(getDates, 'Dates'));
P(since).WFInput = token(CURRENT_DATE);

const lockOut = () => [
  act('notification', { WFNotificationActionTitle: 'Locked', WFNotificationActionBody: 'Earn time in KanjiLock', WFNotificationActionSound: false }),
  act('returntohomescreen'),
];

const gate = [
  getFile,
  getDates,
  ...ifBlock(output(getDates, 'Dates'), NO_VALUE, {}, [...lockOut(), act('exit')]),
  since,
  // seconds from "unlocked until" to now; positive means the time is up
  ...ifBlock(output(since, 'Time Between Dates'), GREATER_THAN, { WFNumberValue: 0 }, lockOut()),
];

const actions = ifBlock(SHORTCUT_INPUT, HAS_VALUE, {}, [save], gate);

const workflow = {
  WFWorkflowClientVersion: '2302.0.4',
  WFWorkflowMinimumClientVersion: 900,
  WFWorkflowMinimumClientVersionString: '900',
  WFWorkflowIcon: { WFWorkflowIconStartColor: 4282601983, WFWorkflowIconGlyphNumber: 59446 },
  WFWorkflowImportQuestions: [],
  WFWorkflowTypes: [],
  WFWorkflowInputContentItemClasses: ['WFStringContentItem'],
  WFWorkflowOutputContentItemClasses: [],
  WFWorkflowHasShortcutInputVariables: true,
  WFWorkflowHasOutputFallback: false,
  WFWorkflowNoInputBehavior: { Name: 'WFWorkflowNoInputBehaviorDoNothing', Parameters: {} },
  WFWorkflowActions: actions,
};

// ---- XML plist ----
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function plist(v, ind = '') {
  const n = ind + '\t';
  if (typeof v === 'boolean') return `${ind}<${v}/>`;
  if (typeof v === 'number') return Number.isInteger(v) ? `${ind}<integer>${v}</integer>` : `${ind}<real>${v}</real>`;
  if (typeof v === 'string') return `${ind}<string>${esc(v)}</string>`;
  if (Array.isArray(v)) return v.length ? `${ind}<array>\n${v.map((x) => plist(x, n)).join('\n')}\n${ind}</array>` : `${ind}<array/>`;
  const keys = Object.keys(v);
  if (!keys.length) return `${ind}<dict/>`;
  return `${ind}<dict>\n${keys.map((k) => `${n}<key>${esc(k)}</key>\n${plist(v[k], n)}`).join('\n')}\n${ind}</dict>`;
}

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
${plist(workflow)}
</plist>
`;
writeFileSync(new URL('../public/KanjiLock.unsigned.shortcut', import.meta.url), xml);
console.log('Wrote public/KanjiLock.unsigned.shortcut');

if (!process.argv.includes('--no-sign')) {
  // curl rather than fetch: the service rejects Node's fetch.
  const out = fileURLToPath(new URL('../public/KanjiLock.shortcut', import.meta.url));
  const input = fileURLToPath(new URL('../public/KanjiLock.unsigned.shortcut', import.meta.url));
  const status = execFileSync('curl', ['-s', '-m', '60', '-o', out, '-w', '%{http_code}', '-X', 'POST',
    'https://hubsign.routinehub.services/sign', '--form-string', 'shortcutName=KanjiLock', '-F', `shortcut=@${input}`]).toString();
  if (status !== '200' || readFileSync(out).subarray(0, 4).toString() !== 'AEA1') {
    rmSync(out, { force: true });
    console.error(`Signing failed (HTTP ${status}). Sign on a Mac instead (see the top of this file).`);
    process.exit(1);
  }
  console.log('Wrote public/KanjiLock.shortcut (signed)');
}
