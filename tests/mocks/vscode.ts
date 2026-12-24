/**
 * In-memory VS Code API mock used by Vitest (aliased as "vscode").
 * Supports the APIs SecretGuard uses: diagnostics, code actions, workspace
 * edits, document events, configuration, messages and quick picks.
 */
import * as nodeFs from "node:fs";
import * as nodePath from "node:path";

export enum FileType {
  Unknown = 0,
  File = 1,
  Directory = 2,
  SymbolicLink = 64
}

export enum StatusBarAlignment {
  Left = 1,
  Right = 2
}

export enum ConfigurationTarget {
  Global = 1,
  Workspace = 2,
  WorkspaceFolder = 3
}

export enum DiagnosticSeverity {
  Error = 0,
  Warning = 1,
  Information = 2,
  Hint = 3
}

export enum ViewColumn {
  Active = -1,
  Beside = -2,
  One = 1,
  Two = 2,
  Three = 3
}

export interface MockWebviewPanel {
  viewType: string;
  title: string;
  webview: { html: string };
  disposed: boolean;
  dispose(): void;
  onDidDispose(callback: () => void): { dispose(): void };
}

export class Uri {
  scheme: string;
  fsPath: string;

  constructor(scheme: string, fsPath: string) {
    this.scheme = scheme;
    this.fsPath = fsPath;
  }

  get path(): string {
    return this.fsPath.replace(/\\/g, "/");
  }

  static file(p: string): Uri {
    return new Uri("file", nodePath.resolve(p));
  }

  static parse(value: string): Uri {
    if (value.startsWith("file://")) return new Uri("file", value.slice("file://".length));
    return new Uri("https", value);
  }

  static joinPath(base: Uri, ...segments: string[]): Uri {
    return new Uri(base.scheme, nodePath.join(base.fsPath, ...segments));
  }

  toString(): string {
    return this.scheme === "file" ? `file://${this.fsPath}` : this.fsPath;
  }
}

export class Position {
  line: number;
  character: number;

  constructor(line: number, character: number) {
    this.line = line;
    this.character = character;
  }
}

export class Range {
  start: Position;
  end: Position;

  constructor(startOrLine: Position | number, endOrChar: Position | number, endChar?: number) {
    if (typeof startOrLine === "number") {
      this.start = new Position(startOrLine, endOrChar as number);
      this.end = new Position(endOrChar as number, endChar as number);
    } else {
      this.start = startOrLine;
      this.end = endOrChar as Position;
    }
  }
}

export class Diagnostic {
  range: Range;
  message: string;
  severity: DiagnosticSeverity;
  source?: string;
  code?: string | number;

  constructor(range: Range, message: string, severity: DiagnosticSeverity = DiagnosticSeverity.Error) {
    this.range = range;
    this.message = message;
    this.severity = severity;
  }
}

export class CodeAction {
  title: string;
  kind?: unknown;
  edit?: WorkspaceEdit;
  diagnostics?: Diagnostic[];
  isPreferred?: boolean;
  command?: unknown;

  constructor(title: string, kind?: unknown) {
    this.title = title;
    this.kind = kind;
  }
}

export const CodeActionKind = {
  QuickFix: { value: "quickfix" },
  Refactor: { value: "refactor" },
  Source: { value: "source" }
};

export interface MockEditEntry {
  type: "replace";
  uri: Uri;
  range: Range;
  newText: string;
}

export class WorkspaceEdit {
  entries: MockEditEntry[] = [];

  replace(uri: Uri, range: Range, newText: string): void {
    this.entries.push({ type: "replace", uri, range, newText });
  }
}

export interface MockDiagnosticCollection {
  name: string;
  entries: Map<string, Diagnostic[]>;
  set(uri: Uri | string, diagnostics: Diagnostic[]): void;
  get(uri: Uri | string): Diagnostic[] | undefined;
  delete(uri: Uri | string): void;
  clear(): void;
  forEach(callback: (uri: Uri, diagnostics: Diagnostic[]) => void): void;
  dispose(): void;
}

export interface MockDocument {
  uri: Uri;
  fileName: string;
  languageId: string;
  version: number;
  isDirty: boolean;
  isClosed: boolean;
  getText(): string;
  setText(text: string): void;
  positionAt(offset: number): Position;
  offsetAt(position: Position): number;
  readonly lineCount: number;
}

function createDocument(uri: Uri, text: string, languageId = "plaintext"): MockDocument {
  let content = text;
  const doc: MockDocument = {
    uri,
    fileName: uri.fsPath,
    languageId,
    version: 1,
    isDirty: false,
    isClosed: false,
    getText(): string {
      return content;
    },
    setText(next: string): void {
      content = next;
      doc.version++;
      doc.isDirty = true;
    },
    positionAt(offset: number): Position {
      const clamped = Math.max(0, Math.min(content.length, offset));
      let line = 0;
      let lineStart = 0;
      for (let i = 0; i < clamped; i++) {
        if (content.charCodeAt(i) === 10) {
          line++;
          lineStart = i + 1;
        }
      }
      return new Position(line, clamped - lineStart);
    },
    offsetAt(position: Position): number {
      let line = 0;
      let index = 0;
      while (line < position.line && index < content.length) {
        if (content.charCodeAt(index) === 10) line++;
        index++;
      }
      if (line < position.line) return content.length;
      return Math.max(0, Math.min(content.length, index + position.character));
    },
    get lineCount(): number {
      return content.split("\n").length;
    }
  };
  return doc;
}

export interface MockMessage {
  level: "info" | "warning";
  message: string;
  items: string[];
  modal: boolean;
}

export interface MockStatusBarItem {
  text: string;
  tooltip: string;
  command: string;
  visible: boolean;
  show(): void;
  hide(): void;
  dispose(): void;
}

export interface MockOutputChannel {
  name: string;
  appendLine(line: string): void;
  append(text: string): void;
  show(): void;
  dispose(): void;
}

type QuickPickResponder = unknown | ((items: any[]) => unknown);

function makeUriKey(uri: Uri | string): string {
  return typeof uri === "string" ? uri : uri.toString();
}

function createDiagnosticCollection(name: string): MockDiagnosticCollection {
  const entries = new Map<string, Diagnostic[]>();
  const collection: MockDiagnosticCollection = {
    name,
    entries,
    set(uri: Uri | string, diagnostics: Diagnostic[]): void {
      entries.set(makeUriKey(uri), diagnostics);
    },
    get(uri: Uri | string): Diagnostic[] | undefined {
      return entries.get(makeUriKey(uri));
    },
    delete(uri: Uri | string): void {
      entries.delete(makeUriKey(uri));
    },
    clear(): void {
      entries.clear();
    },
    forEach(callback: (uri: Uri, diagnostics: Diagnostic[]) => void): void {
      for (const [key, diagnostics] of entries) callback(Uri.parse(key), diagnostics);
    },
    dispose(): void {
      entries.clear();
    }
  };
  return collection;
}

export const __mock = {
  config: new Map<string, unknown>(),
  configUpdates: [] as Array<{ key: string; value: unknown; target?: unknown }>,
  clipboard: "",
  messages: [] as MockMessage[],
  responses: { info: [] as Array<string | undefined>, warning: [] as Array<string | undefined> },
  inputBoxResponses: [] as Array<string | undefined | ((options: any) => string | undefined)>,
  quickPickResponses: [] as QuickPickResponder[],
  openedUrls: [] as string[],
  commands: new Map<string, (...args: any[]) => any>(),
  workspaceFolders: [] as Array<{ uri: Uri; name: string; index: number }>,
  activeTextEditor: undefined as { document: MockDocument } | undefined,
  statusBarItems: [] as MockStatusBarItem[],
  diagnosticCollections: [] as MockDiagnosticCollection[],
  outputLines: [] as string[],
  textDocuments: [] as MockDocument[],
  shownDocuments: [] as string[],
  codeActionProviders: [] as Array<{ selector: unknown; provider: any }>,
  webviewPanels: [] as MockWebviewPanel[],
  listeners: {
    didOpen: [] as Array<(doc: any) => void>,
    didChange: [] as Array<(event: any) => void>,
    didSave: [] as Array<(doc: any) => void>,
    didClose: [] as Array<(doc: any) => void>
  },

  reset(): void {
    this.config.clear();
    this.configUpdates = [];
    this.clipboard = "";
    this.messages = [];
    this.responses = { info: [], warning: [] };
    this.inputBoxResponses = [];
    this.quickPickResponses = [];
    this.openedUrls = [];
    this.commands.clear();
    this.workspaceFolders = [];
    this.activeTextEditor = undefined;
    this.statusBarItems = [];
    this.diagnosticCollections = [];
    this.outputLines = [];
    this.textDocuments = [];
    this.shownDocuments = [];
    this.codeActionProviders = [];
    this.webviewPanels = [];
    this.listeners = { didOpen: [], didChange: [], didSave: [], didClose: [] };
  },

  setWorkspace(dir: string): void {
    this.workspaceFolders = [{ uri: Uri.file(dir), name: nodePath.basename(dir), index: 0 }];
  },

  createDocument(uriOrPath: Uri | string, text: string, languageId = "plaintext"): MockDocument {
    const uri = typeof uriOrPath === "string" ? Uri.file(uriOrPath) : uriOrPath;
    return createDocument(uri, text, languageId);
  },

  openDocument(uriOrPath: Uri | string, text: string, languageId = "plaintext"): MockDocument {
    const doc = this.createDocument(uriOrPath, text, languageId);
    this.textDocuments = this.textDocuments.filter((existing) => existing.uri.toString() !== doc.uri.toString());
    this.textDocuments.push(doc);
    return doc;
  },

  fireDidOpen(doc: MockDocument): void {
    for (const listener of this.listeners.didOpen) listener(doc);
  },

  fireDidChange(doc: MockDocument): void {
    for (const listener of this.listeners.didChange) {
      listener({ document: doc, contentChanges: [{ text: doc.getText() }] });
    }
  },

  fireDidSave(doc: MockDocument): void {
    for (const listener of this.listeners.didSave) listener(doc);
  },

  fireDidClose(doc: MockDocument): void {
    doc.isClosed = true;
    for (const listener of this.listeners.didClose) listener(doc);
  },

  applyEdit(edit: WorkspaceEdit): boolean {
    for (const entry of edit.entries) {
      const doc = this.textDocuments.find((candidate) => candidate.uri.toString() === entry.uri.toString());
      if (!doc) continue;
      const start = doc.offsetAt(entry.range.start);
      const end = doc.offsetAt(entry.range.end);
      const text = doc.getText();
      doc.setText(text.slice(0, start) + entry.newText + text.slice(end));
    }
    return true;
  }
};

function handleMessage(level: "info" | "warning", args: any[]): Promise<string | undefined> {
  const message = String(args[0]);
  let rest = args.slice(1);
  let modal = false;
  if (rest[0] && typeof rest[0] === "object" && !(rest[0] instanceof String)) {
    modal = Boolean(rest[0].modal);
    rest = rest.slice(1);
  }
  const items = rest.map((item) => String(item));
  __mock.messages.push({ level, message, items, modal });
  const queue = level === "info" ? __mock.responses.info : __mock.responses.warning;
  const answer = queue.length > 0 ? queue.shift() : undefined;
  return Promise.resolve(answer);
}

export const workspace = {
  get workspaceFolders(): Array<{ uri: Uri; name: string; index: number }> | undefined {
    return __mock.workspaceFolders.length > 0 ? __mock.workspaceFolders : undefined;
  },
  get textDocuments(): MockDocument[] {
    return __mock.textDocuments;
  },
  getWorkspaceFolder(uri: Uri): { uri: Uri; name: string; index: number } | undefined {
    return __mock.workspaceFolders.find((folder) => {
      const rel = nodePath.relative(folder.uri.fsPath, uri.fsPath);
      return rel === "" || (!rel.startsWith("..") && !nodePath.isAbsolute(rel));
    });
  },
  getConfiguration(section?: string) {
    const full = (key: string) => (section ? `${section}.${key}` : key);
    return {
      get<T>(key: string, defaultValue?: T): T {
        return __mock.config.has(full(key)) ? (__mock.config.get(full(key)) as T) : (defaultValue as T);
      },
      async update(key: string, value: unknown, target?: unknown): Promise<void> {
        __mock.config.set(full(key), value);
        __mock.configUpdates.push({ key: full(key), value, target });
      }
    };
  },
  async applyEdit(edit: WorkspaceEdit): Promise<boolean> {
    return __mock.applyEdit(edit);
  },
  async openTextDocument(uri: Uri): Promise<MockDocument> {
    const existing = __mock.textDocuments.find((doc) => doc.uri.toString() === uri.toString());
    if (existing) return existing;
    const text = nodeFs.existsSync(uri.fsPath) ? nodeFs.readFileSync(uri.fsPath, "utf8") : "";
    return createDocument(uri, text);
  },
  onDidOpenTextDocument(listener: (doc: any) => void): { dispose(): void } {
    __mock.listeners.didOpen.push(listener);
    return { dispose: () => {} };
  },
  onDidChangeTextDocument(listener: (event: any) => void): { dispose(): void } {
    __mock.listeners.didChange.push(listener);
    return { dispose: () => {} };
  },
  onDidSaveTextDocument(listener: (doc: any) => void): { dispose(): void } {
    __mock.listeners.didSave.push(listener);
    return { dispose: () => {} };
  },
  onDidCloseTextDocument(listener: (doc: any) => void): { dispose(): void } {
    __mock.listeners.didClose.push(listener);
    return { dispose: () => {} };
  }
};

export const window = {
  get activeTextEditor(): { document: MockDocument } | undefined {
    return __mock.activeTextEditor;
  },
  createWebviewPanel(viewType: string, title: string): MockWebviewPanel {
    const disposeListeners: Array<() => void> = [];
    const panel: MockWebviewPanel = {
      viewType,
      title,
      webview: { html: "" },
      disposed: false,
      dispose() {
        panel.disposed = true;
        for (const listener of disposeListeners) listener();
      },
      onDidDispose(callback: () => void) {
        disposeListeners.push(callback);
        return { dispose: () => {} };
      }
    };
    __mock.webviewPanels.push(panel);
    return panel;
  },
  createStatusBarItem(_alignment?: StatusBarAlignment, _priority?: number): MockStatusBarItem {
    const item: MockStatusBarItem = {
      text: "",
      tooltip: "",
      command: "",
      visible: false,
      show() {
        this.visible = true;
      },
      hide() {
        this.visible = false;
      },
      dispose() {
        this.visible = false;
      }
    };
    __mock.statusBarItems.push(item);
    return item;
  },
  createOutputChannel(name: string): MockOutputChannel {
    const channel: MockOutputChannel = {
      name,
      appendLine(line: string): void {
        __mock.outputLines.push(line);
      },
      append(text: string): void {
        __mock.outputLines.push(text);
      },
      show(): void {
        /* no-op */
      },
      dispose(): void {
        /* no-op */
      }
    };
    return channel;
  },
  showInformationMessage(...args: any[]): Promise<string | undefined> {
    return handleMessage("info", args);
  },
  showWarningMessage(...args: any[]): Promise<string | undefined> {
    return handleMessage("warning", args);
  },
  async showInputBox(options: any): Promise<string | undefined> {
    if (__mock.inputBoxResponses.length === 0) return undefined;
    const responder = __mock.inputBoxResponses.shift();
    if (typeof responder === "function") return responder(options);
    return responder;
  },
  async showQuickPick(items: any[], _options?: any): Promise<any> {
    if (__mock.quickPickResponses.length === 0) return undefined;
    const responder = __mock.quickPickResponses.shift();
    if (typeof responder === "function") return responder(items);
    if (typeof responder === "string") {
      return items.find((item) => item.id === responder || String(item.label ?? "").includes(responder));
    }
    return responder;
  },
  async showTextDocument(uriOrDoc: any): Promise<any> {
    const uri = uriOrDoc && uriOrDoc.uri ? uriOrDoc.uri : uriOrDoc;
    if (uri && typeof uri.toString === "function") __mock.shownDocuments.push(uri.toString());
    return { document: uriOrDoc };
  }
};

export const commands = {
  registerCommand(id: string, handler: (...args: any[]) => any): { dispose(): void } {
    __mock.commands.set(id, handler);
    return {
      dispose() {
        __mock.commands.delete(id);
      }
    };
  },
  async executeCommand<T = unknown>(id: string, ...args: any[]): Promise<T> {
    const handler = __mock.commands.get(id);
    if (!handler) throw new Error(`Mock vscode: command not registered: ${id}`);
    return handler(...args);
  }
};

export const languages = {
  createDiagnosticCollection(name?: string): MockDiagnosticCollection {
    const collection = createDiagnosticCollection(name ?? "default");
    __mock.diagnosticCollections.push(collection);
    return collection;
  },
  registerCodeActionsProvider(selector: unknown, provider: any, metadata?: unknown): { dispose(): void } {
    __mock.codeActionProviders.push({ selector, provider });
    void metadata;
    return { dispose: () => {} };
  }
};

export const env = {
  clipboard: {
    async writeText(text: string): Promise<void> {
      __mock.clipboard = text;
    },
    async readText(): Promise<string> {
      return __mock.clipboard;
    }
  },
  async openExternal(uri: Uri): Promise<boolean> {
    __mock.openedUrls.push(uri.toString());
    return true;
  }
};

export function createMockContext(extensionPath?: string): any {
  const secrets = new Map<string, string>();
  const globalStateMap = new Map<string, unknown>();
  return {
    subscriptions: [] as Array<{ dispose(): void }>,
    extensionPath: extensionPath ?? process.cwd(),
    extensionUri: Uri.file(extensionPath ?? process.cwd()),
    secrets: {
      async get(key: string): Promise<string | undefined> {
        return secrets.get(key);
      },
      async store(key: string, value: string): Promise<void> {
        secrets.set(key, value);
      },
      async delete(key: string): Promise<void> {
        secrets.delete(key);
      }
    },
    globalState: {
      get(key: string, defaultValue?: unknown): unknown {
        return globalStateMap.has(key) ? globalStateMap.get(key) : defaultValue;
      },
      async update(key: string, value: unknown): Promise<void> {
        globalStateMap.set(key, value);
      }
    },
    __secrets: secrets,
    __globalState: globalStateMap
  };
}
