// pdf-parse for the demo: the package's own browser build, loaded only when
// a PDF is read (it's about 1 MB, plus pdf.js's 2 MB worker). The server's
// resume reader (services/resume/resumeParser.js) uses it as it does on the
// server: new PDFParse({ data }), getText(), getInfo(), destroy().
let loading = null;

const load = () => (loading ||= Promise.all([
  import("../../../../../server/node_modules/pdf-parse/dist/pdf-parse/web/pdf-parse.es.js"),
  import("../../../../../server/node_modules/pdf-parse/dist/pdf-parse/web/pdf.worker.mjs?url")
]).then(([pdfParse, worker]) => {
  pdfParse.PDFParse.setWorker(worker.default);
  return pdfParse.PDFParse;
}));

export class PDFParse {
  constructor(options) {
    this.options = options;
    this.parser = null;
  }

  async open() {
    if (!this.parser) this.parser = new (await load())(this.options);
    return this.parser;
  }

  async getText(...args) {
    return (await this.open()).getText(...args);
  }

  async getInfo(...args) {
    return (await this.open()).getInfo(...args);
  }

  async destroy() {
    if (this.parser) await this.parser.destroy();
  }
}

export default { PDFParse };
