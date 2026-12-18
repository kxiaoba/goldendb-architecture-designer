/* Maps the v1 worksheet contract to the existing business-intake JSON validator. */
(function (root) {
  'use strict';
  const fields = root.GoldenDBIntakeXlsxFields, zip = root.GoldenDBIntakeZip;
  const intake = root.GoldenDBBusinessIntake, source = root.GoldenDBStrictJsonSource;
  const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const PACKAGE = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const TYPES = 'http://schemas.openxmlformats.org/package/2006/content-types';
  const limits = Object.freeze({ ...zip.LIMITS, cells: 4500, sharedStrings: 4500, textBytes: 512 * 1024 });
  const parts = /^(?:\[Content_Types\]\.xml|_rels\/\.rels|docProps\/(?:app|core|custom)\.xml|xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|theme\/theme[1-3]\.xml|worksheets\/sheet[1-3]\.xml))$/;
  const directories = new Set(['_rels/', 'docProps/', 'xl/', 'xl/_rels/', 'xl/theme/', 'xl/worksheets/']);
  const children = (node, name, ns = NS) => [...(node?.children ?? [])].filter(e => e.namespaceURI === ns && e.localName === name);
  const col = index => String.fromCharCode(65 + index);
  const encoder = new TextEncoder();
  function invalid(location, message) {
    throw Object.assign(new Error(message), { location });
  }

  function readXml(packageParts, part, name, ns = NS) {
    const xml = packageParts.get(part);
    if (!xml || /<!\s*(?:DOCTYPE|ENTITY)/i.test(xml)) invalid(part, '缺少所需 XML，或包含不支持的实体声明。');
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    if (doc.documentElement.namespaceURI !== ns || doc.documentElement.localName !== name ||
        doc.getElementsByTagNameNS('*', 'parsererror').length) invalid(part, 'XML 内容或命名空间无法识别。');
    return doc.documentElement;
  }

  function relationships(packageParts, part, allowed) {
    const node = readXml(packageParts, part, 'Relationships', PACKAGE);
    const result = new Map();
    for (const rel of children(node, 'Relationship', PACKAGE)) {
      const id = rel.getAttribute('Id'), type = rel.getAttribute('Type'), target = rel.getAttribute('Target');
      const rule = allowed.find(([key]) => type === key);
      const entry = target?.startsWith('/') ? target.slice(1) : (part === '_rels/.rels' ? '' : 'xl/') + target;
      if (!id || result.has(id) || !target || rel.getAttribute('TargetMode') === 'External' ||
          !rule?.[1].test(entry) || !packageParts.has(entry))
        invalid(part, '关系目标、类型或标识无效。请移除外部链接和额外对象。');
      result.set(id, { type, entry });
    }
    return result;
  }

  function textValue(node, location) {
    const plain = children(node, 't');
    const runs = children(node, 'r');
    const strings = runs.length ? runs.map(run => children(run, 't')[0]?.textContent ?? '') : plain.map(t => t.textContent);
    if ((plain.length && runs.length) || plain.length > 1) invalid(location, '文本单元格结构无效。');
    return checkedText(strings.join(''), location);
  }

  function checkedText(raw, location) {
    // A single pass preserves literals protected with the _x005F_ escape.
    const value = raw.replace(/_x([0-9a-f]{4})_/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    if (value.length > intake.LIMITS.text) invalid(location, '单个文本超过 2000 字符。');
    for (const ch of value) {
      const n = ch.codePointAt(0);
      if (n < 32 && ![9, 10, 13].includes(n) || n >= 0xd800 && n <= 0xdfff || n === 0xfffe || n === 0xffff)
        invalid(location, '文本包含不支持的控制字符或无效 Unicode。');
    }
    return value === '' ? null : value;
  }

  function sharedValues(packageParts) {
    if (!packageParts.has('xl/sharedStrings.xml')) return [];
    const shared = readXml(packageParts, 'xl/sharedStrings.xml', 'sst');
    const items = children(shared, 'si');
    if (items.length > limits.sharedStrings) invalid('xl/sharedStrings.xml', '共享字符串条目超过工具限额。');
    // Decode text at the referring cell so length/character errors name the input location.
    return items;
  }

  function formats(packageParts) {
    if (!packageParts.has('xl/styles.xml')) return [true];
    const styles = readXml(packageParts, 'xl/styles.xml', 'styleSheet');
    const explicitFormats = new Map();
    for (const format of children(children(styles, 'numFmts')[0], 'numFmt')) {
      const rawId = format.getAttribute('numFmtId'), id = Number(rawId);
      if (!/^\d{1,10}$/.test(rawId) || id > 0xffffffff || explicitFormats.has(id))
        invalid('xl/styles.xml', '数字格式编号无效或重复。');
      explicitFormats.set(id, format.getAttribute('formatCode') ?? '');
    }
    const plainNumber = style => {
      const id = Number(style?.getAttribute('numFmtId') ?? 0);
      // Native writers may include unused built-in formats. Only plain formats
      // can supply numeric inputs, including when a built-in ID is explicit.
      const code = explicitFormats.get(id);
      if (id >= 0 && id <= 4 && Number.isInteger(id) && code == null) return true;
      return (id <= 4 || id >= 164) && /^(?:General|(?:0|#,##0)(?:\.0{1,15})?)$/i.test(code ?? '');
    };
    const parents = children(children(styles, 'cellStyleXfs')[0], 'xf');
    return children(children(styles, 'cellXfs')[0], 'xf').map(xf => {
      const base = parents[Number(xf.getAttribute('xfId') ?? 0)];
      return plainNumber(xf) && plainNumber(base);
    });
  }

  function readSheet(packageParts, part, sheet, width, maxRow, shared, styles, budget) {
    const xml = readXml(packageParts, part, 'worksheet');
    const prohibited = ['mergeCells', 'hyperlinks', 'oleObjects', 'controls', 'drawing', 'legacyDrawing',
      'conditionalFormatting', 'dataValidations', 'tableParts', 'extLst', 'autoFilter', 'sheetProtection'];
    if (prohibited.some(name => xml.getElementsByTagNameNS('*', name).length))
      invalid(sheet, '请移除合并、链接、绘图、筛选或其他模板之外的对象。');
    const columns = [...xml.getElementsByTagNameNS(NS, 'col')];
    if (columns.some(c => ['1', 'true'].includes(c.getAttribute('hidden'))))
      invalid(sheet, '请取消隐藏列后重新导入。');
    const data = children(xml, 'sheetData');
    if (data.length !== 1) invalid(sheet, '缺少唯一的工作表数据区。');
    const rows = new Map();
    for (const row of children(data[0], 'row')) {
      const rawRow = row.getAttribute('r'), n = Number(rawRow);
      if (!/^[1-9]\d{0,2}$/.test(rawRow) || n > maxRow || rows.has(n))
        invalid(sheet + ' 第 ' + rawRow + ' 行', '行号重复或超出模板范围。');
      if (['1', 'true'].includes(row.getAttribute('hidden'))) invalid(sheet + ' 第 ' + n + ' 行', '请取消隐藏行。');
      const values = new Map();
      rows.set(n, values);
      for (const cell of children(row, 'c')) {
        const ref = cell.getAttribute('r'), location = sheet + '!' + (ref || '第 ' + n + ' 行');
        if (++budget.cells > limits.cells) invalid(location, '单元格数量超过工具限额。');
        if (!ref || !/^[A-Z][1-9]\d{0,2}$/.test(ref) || Number(ref.slice(1)) !== n ||
            ref.charCodeAt(0) - 65 >= width || values.has(ref[0])) invalid(location, '单元格位置重复或超出模板列范围。');
        if (cell.getElementsByTagNameNS('*', 'f').length) invalid(location, '此单元格含公式。请粘贴为值。');
        const type = cell.getAttribute('t') ?? 'n';
        const vs = children(cell, 'v'), strings = children(cell, 'is');
        if (vs.length + strings.length > 1 || !['n', 's', 'str', 'inlineStr'].includes(type) ||
            (type === 'inlineStr' ? vs.length : strings.length))
          invalid(location, '只支持文本、数字或空白单元格。');
        const raw = vs[0]?.textContent;
        let value = null;
        if (type === 'str' && raw != null) value = checkedText(raw, location);
        if (type === 'inlineStr' && strings.length) value = textValue(strings[0], location);
        if (type === 's') {
          if (!/^\d{1,5}$/.test(raw) || !shared[Number(raw)]) invalid(location, '共享字符串索引无效。');
          value = textValue(shared[Number(raw)], location);
        }
        if (type === 'n' && raw != null && raw !== '') {
          const column = ref.charCodeAt(0) - 64;
          const columnStyle = columns.find(c => Number(c.getAttribute('min')) <= column && Number(c.getAttribute('max')) >= column);
          const style = cell.getAttribute('s') ?? row.getAttribute('s') ?? columnStyle?.getAttribute('style') ?? '0';
          if (!/^\d{1,5}$/.test(style) || styles[Number(style)] !== true)
            invalid(location, '请用常规或普通数字格式。比例列填写数字 50 表示 50%。请移除日期、百分比或带单位／缩放的格式。');
          const num = Number(raw);
          if (raw.length > 64 || !/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d{1,4})?$/.test(raw) ||
              !Number.isFinite(num) || Math.abs(num) > Number.MAX_SAFE_INTEGER ||
              source.decimal(raw) !== source.decimal(String(num))) invalid(location, '数值超出可精确读取的范围，请复核原始记录。');
          value = num;
        }
        if (typeof value === 'string') {
          budget.text += encoder.encode(value).length;
          if (budget.text > limits.textBytes) invalid(location, '文本总量超过 512 KiB 工具限额。');
        }
        values.set(ref[0], value);
      }
    }
    return rows;
  }

  function mapRows(info, demand, intent) {
    const lookup = new Map([['$', fields.INFO + '!B2'], ['$.project.id', fields.INFO + '!B3'],
      ['$.project.name', fields.INFO + '!B4'], ['$.tenants', fields.DEMAND + '!A2']]);
    const read = (rows, row, column) => rows.get(row)?.get(column) ?? null;
    for (const [n, label] of [[2, '模板版本'], [3, '项目ID'], [4, '项目名称']]) {
      if (read(info, n, 'A') !== label) invalid(fields.INFO + '!A' + n, '模板字段位置或名称已改变。');
    }
    if (read(info, 2, 'B') !== fields.VERSION) invalid(fields.INFO + '!B2', '模板版本无效。请下载 v1 模板。');
    for (const n of [1, 5, 6, 7, 8, 9, 10]) {
      if (n !== 1 && read(info, n, 'B') !== null) invalid(fields.INFO + '!B' + n, '此行用于说明。请填写项目字段或业务调研表。');
    }
    const id = read(info, 3, 'B'), name = read(info, 4, 'B');
    for (const [value, n] of [[id, 3], [name, 4]]) if (value != null && typeof value !== 'string')
      invalid(fields.INFO + '!B' + n, '项目字段请用文本格式录入。');
    const document = { schema: intake.SCHEMA, kind: 'business-demand', tenants: [] };
    if (id != null || name != null) document.project = { ...(id != null && { id }), ...(name != null && { name }) };
    function dataRows(rows, spec, sheet) {
      spec.forEach(([, label], i) => {
        if (read(rows, 1, col(i)) !== label) invalid(sheet + '!' + col(i) + '1', '表头与 v1 模板不一致。');
      });
      return [...rows].sort(([a], [b]) => a - b).filter(([n, values]) => n > 1 && [...values.values()].some(v => v !== null));
    }
    const targets = new Map();
    function copyFields(spec, sheet, n, values, target, path, skipId) {
      for (const [i, [key,, type]] of spec.entries()) {
        const location = sheet + '!' + col(i) + n, value = values.get(col(i)) ?? null;
        if (!skipId || i > 0) lookup.set(path + '.' + key, location);
        if (value == null || (skipId && i === 0)) continue;
        if (typeof value !== (type === 'text' ? 'string' : 'number'))
          invalid(location, type === 'text' ? '请设为文本后重新输入。原始前导零无法从数值恢复。' : '请填数值单元格，未知留空。');
        const steps = key.split('.'), field = steps.pop();
        const object = steps.reduce((o, k) => o[k] ?? (o[k] = {}), target);
        object[field] = value;
      }
    }
    for (const [n, values] of dataRows(demand, fields.demand, fields.DEMAND)) {
      const target = { capacity: {}, online: {}, batch: {} }, path = '$.tenants[' + document.tenants.length + ']';
      lookup.set(path, fields.DEMAND + '!A' + n);
      for (const [k, c] of [['capacity', 'D'], ['online', 'M'], ['batch', 'S']])
        lookup.set(path + '.' + k, fields.DEMAND + '!' + c + n);
      copyFields(fields.demand, fields.DEMAND, n, values, target, path, false);
      lookup.set(path + '.name', fields.DEMAND + '!B' + n);
      targets.set(target.tenantId, { target, path });
      document.tenants.push(target);
    }
    const matched = new Set();
    // Validate demand IDs before resolving optional intent rows.
    const duplicates = new Set();
    for (const t of document.tenants) {
      if (typeof t.tenantId !== 'string') continue;
      if (duplicates.has(t.tenantId)) invalid(lookup.get('$.tenants[' + document.tenants.indexOf(t) + '].tenantId'), '业务ID重复。');
      duplicates.add(t.tenantId);
    }
    for (const [n, values] of dataRows(intent, fields.intent, fields.INTENT)) {
      const key = values.get('A'), location = fields.INTENT + '!A' + n;
      if (typeof key !== 'string' || !targets.has(key) || matched.has(key))
        invalid(location, '可选意图须按业务调研中唯一的文本 ID 对应，每个 ID 最多一行。');
      if (![...values].some(([c, v]) => c !== 'A' && v != null))
        invalid(location, '请填写该业务的可选意图，或清空整行。');
      matched.add(key);
      const { target, path } = targets.get(key);
      lookup.set(path + '.intent', location);
      copyFields(fields.intent, fields.INTENT, n, values, target, path, true);
    }
    return { document, lookup };
  }

  async function evaluate(bytes) {
    try {
      const pkg = await zip.read(bytes, part => parts.test(part), part => directories.has(part));
      const types = readXml(pkg, '[Content_Types].xml', 'Types', TYPES);
      if (children(types, 'Override', TYPES).some(e => !parts.test(e.getAttribute('PartName')?.slice(1) ?? '')) ||
          [...types.children].some(e => /macro|activex|external|oleobject/i.test(e.getAttribute('ContentType') ?? '')))
        invalid('[Content_Types].xml', '含有宏、外部关系或非模板内容类型。');
      const rootLinks = relationships(pkg, '_rels/.rels', [
        [REL + '/officeDocument', /^xl\/workbook\.xml$/],
        [PACKAGE + '/metadata/core-properties', /^docProps\/core\.xml$/],
        [REL + '/extended-properties', /^docProps\/app\.xml$/],
        [REL + '/custom-properties', /^docProps\/custom\.xml$/]
      ]);
      if ([...rootLinks.values()].filter(v => v.type === REL + '/officeDocument').length !== 1)
        invalid('_rels/.rels', '缺少唯一的工作簿入口。');
      const wb = readXml(pkg, 'xl/workbook.xml', 'workbook');
      if (['definedName', 'externalReference', 'pivotCache'].some(name => wb.getElementsByTagNameNS('*', name).length))
        invalid('工作簿', '请移除定义名称、外部引用或数据透视缓存。');
      const links = relationships(pkg, 'xl/_rels/workbook.xml.rels', [
        [REL + '/worksheet', /^xl\/worksheets\/sheet[1-3]\.xml$/],
        [REL + '/styles', /^xl\/styles\.xml$/],
        [REL + '/sharedStrings', /^xl\/sharedStrings\.xml$/],
        [REL + '/theme', /^xl\/theme\/theme[1-3]\.xml$/]
      ]);
      const sheets = children(children(wb, 'sheets')[0], 'sheet');
      const specifications = new Map([[fields.INFO, [3, 10]], [fields.DEMAND, [fields.demand.length, 101]], [fields.INTENT, [fields.intent.length, 101]]]);
      const shared = sharedValues(pkg), styles = formats(pkg), parsed = new Map(), used = new Set();
      const budget = { cells: 0, text: 0 };
      if (sheets.length !== specifications.size) invalid('工作簿', '须保留三张模板工作表。');
      for (const sh of sheets) {
        const name = sh.getAttribute('name'), entry = links.get(sh.getAttributeNS(REL, 'id'));
        if (!specifications.has(name) || parsed.has(name) || entry?.type !== REL + '/worksheet' ||
            used.has(entry.entry) || ![null, 'visible'].includes(sh.getAttribute('state')))
          invalid(name || '工作簿', '工作表名称、关系或可见状态无效。');
        used.add(entry.entry);
        parsed.set(name, readSheet(pkg, entry.entry, name, ...specifications.get(name), shared, styles, budget));
      }
      if ([...pkg.keys()].some(p => p.startsWith('xl/worksheets/') && !used.has(p)))
        invalid('工作簿', '存在未列入模板的工作表。');
      const { document, lookup } = mapRows(parsed.get(fields.INFO), parsed.get(fields.DEMAND), parsed.get(fields.INTENT));
      const report = intake.evaluate(JSON.stringify(document));
      const issues = report.issues.map(issue => {
        let path = issue.path;
        while (!lookup.has(path) && path.includes('.')) path = path.slice(0, path.lastIndexOf('.'));
        return { ...issue, location: lookup.get(path) ?? fields.DEMAND };
      });
      return { ...report, issues, inputFormat: fields.VERSION };
    } catch (error) {
      return {
        schema: intake.SCHEMA, status: 'XLSX 预检失败', inputFormat: fields.VERSION,
        valid: false, declarationComplete: false, document: null, tenants: [], errorCount: 1, unknownCount: 0,
        canApply: false, canDeploy: false, productionApproved: false, limitation: '请修正或重新下载 v1 调研模板。',
        issues: [{ severity: 'error', path: '$', location: error.location ?? 'XLSX 文件', message: error.message,
          method: '按工作表和单元格位置修正。' }]
      };
    }
  }

  root.GoldenDBBusinessIntakeXlsx = { evaluate, LIMITS: limits };
})(globalThis);
