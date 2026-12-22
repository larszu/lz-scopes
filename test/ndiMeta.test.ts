import { describe, expect, it } from 'vitest';
import { indentXml, parseNdiMeta } from '../src/ndiMeta';

describe('NDI metadata (#306)', () => {
  const xml = '<ndi_product long_name="NDI Camera" model_name="X1" serial="SN42"/><ndi_capabilities ntk_ptz="true"/>';
  it('shows known fields in plain text', () => {
    const m = parseNdiMeta(xml);
    expect(m.fields).toContainEqual(['Modell', 'X1']);
    expect(m.fields).toContainEqual(['Seriennummer', 'SN42']);
    expect(m.fields).toContainEqual(['PTZ', 'ja']);
  });
  it('indents nested XML', () => {
    expect(indentXml('<a><b>1</b><c><d/></c></a>')).toBe('<a>\n  <b>1</b>\n  <c>\n    <d/>\n  </c>\n</a>');
  });
});
