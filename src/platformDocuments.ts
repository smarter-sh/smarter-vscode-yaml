/**
 * Read-only documents of text the extension made, such as a resource's manifest as the platform has
 * it, so that they can be opened in a diff editor without an unsaved editor for each.
 */
import * as vscode from "vscode";

export const SCHEME = "smarter-platform";

export class PlatformDocuments
  implements vscode.TextDocumentContentProvider, vscode.Disposable
{
  private readonly contents = new Map<string, string>();
  private readonly changeEmitter = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this.changeEmitter.event;

  /**
   * Store a document's text, and return its uri, e.g. smarter-platform:/<host>/<Kind>/<name>.yaml.
   * The extension sets the document's language.
   */
  set(parts: string[], text: string, extension = ".yaml"): vscode.Uri {
    const uri = vscode.Uri.from({
      scheme: SCHEME,
      path: "/" + parts.map(encodeURIComponent).join("/") + extension,
    });
    this.contents.set(uri.toString(), text);
    this.changeEmitter.fire(uri);
    return uri;
  }

  provideTextDocumentContent(uri: vscode.Uri): string {
    return this.contents.get(uri.toString()) ?? "";
  }

  dispose(): void {
    this.changeEmitter.dispose();
    this.contents.clear();
  }
}
