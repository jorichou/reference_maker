declare module "@citation-js/core" {
  export class Cite {
    constructor(data: unknown);
    data: Record<string, unknown>[];
    format(type: string, options?: Record<string, unknown>): string;
  }
  export const plugins: {
    config: {
      get(name: string): {
        engine(
          data: unknown[],
          style: string,
          locale: string,
          format: string,
        ): {
          updateItems(ids: string[], nosort?: boolean): string[];
          sys: { wrapBibliographyEntry?: (id: string) => [string, string] };
          makeBibliography(): [unknown, string[]];
        };
        styles: { add(name: string, xml: string): void };
        locales: { add(name: string, xml: string): void };
      };
    };
  };
}
declare module "@citation-js/plugin-csl";
declare module "@citation-js/plugin-bibtex";
