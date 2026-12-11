// lib/pdfGenerator.ts

import { jsPDF } from 'jspdf';

const BRASAO_CAMAQUA_URL = '/images/brasao_camaqua_final.png';
const BRASAO_SIM_URL = '/images/brasao-sim.png';

async function loadImageAsDataUrl(url: string): Promise<string | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

function safeStr(val: string | number | null | undefined, fallback = ''): string {
  if (val === null || val === undefined) return fallback;
  const s = String(val).trim();
  return s || fallback;
}

function cleanFieldValue(val: string | number | null | undefined): string {
  if (val === null || val === undefined) return '';
  const s = String(val).trim();
  if (!s || s.toLowerCase() === 'não informado') return '';
  return s;
}

function sanitizeFilenamePart(val: string | number): string {
  return String(val).replace(/[^a-zA-Z0-9_\-]+/g, '_');
}

function drawOfficialHeader(
  doc: jsPDF,
  margin: number,
  contentWidth: number,
  y: number,
  leftLogo: string | null,
  rightLogo: string | null
): number {
  const headerH = 24;
  doc.setDrawColor(130);
  doc.setLineWidth(0.4);
  doc.rect(margin, y, contentWidth, headerH);

  if (leftLogo) {
    try {
      doc.addImage(leftLogo, 'PNG', margin + 3, y + 2, 20, 20, undefined, 'FAST');
    } catch {
      // ignore invalid image
    }
  }
  if (rightLogo) {
    try {
      doc.addImage(rightLogo, 'PNG', margin + contentWidth - 23, y + 2, 20, 20, undefined, 'FAST');
    } catch {
      // ignore invalid image
    }
  }

  const centerX = margin + contentWidth / 2;
  doc.setTextColor(0);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text('ESTADO DO RIO GRANDE DO SUL', centerX, y + 6, { align: 'center' });
  doc.text('PREFEITURA MUNICIPAL DE CAMAQUÃ', centerX, y + 10.5, { align: 'center' });
  doc.text('SECRETARIA MUNICIPAL DE DESENVOLVIMENTO RURAL', centerX, y + 15, { align: 'center' });
  doc.setFont('helvetica', 'bold');
  doc.text('SERVIÇO DE INSPEÇÃO MUNICIPAL', centerX, y + 19.8, { align: 'center' });

  return y + headerH + 6;
}

function drawSectionHeader(
  doc: jsPDF,
  margin: number,
  contentWidth: number,
  y: number,
  title: string
): number {
  const rowH = 6.5;
  doc.setFillColor(240, 240, 240);
  doc.setDrawColor(130);
  doc.setLineWidth(0.35);
  doc.rect(margin, y, contentWidth, rowH, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(0);
  doc.text(title, margin + 2.5, y + 4.5);
  return y + rowH;
}

function drawSplitRow(
  doc: jsPDF,
  margin: number,
  contentWidth: number,
  y: number,
  leftText: string,
  rightText: string | null
): number {
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const padX = 2.5;
  const lineH = 4.2;

  if (rightText === null) {
    const lines = doc.splitTextToSize(leftText, contentWidth - padX * 2) as string[];
    const rowH = Math.max(6.5, lines.length * lineH + 2.6);
    doc.setDrawColor(130);
    doc.setLineWidth(0.3);
    doc.rect(margin, y, contentWidth, rowH);
    doc.text(lines, margin + padX, y + 4.4);
    return y + rowH;
  }

  const halfW = contentWidth / 2;
  const leftLines = doc.splitTextToSize(leftText, halfW - padX * 2) as string[];
  const rightLines = doc.splitTextToSize(rightText, halfW - padX * 2) as string[];
  const maxLines = Math.max(leftLines.length, rightLines.length, 1);
  const rowH = Math.max(6.5, maxLines * lineH + 2.6);

  doc.setDrawColor(130);
  doc.setLineWidth(0.3);
  doc.rect(margin, y, halfW, rowH);
  doc.rect(margin + halfW, y, halfW, rowH);
  doc.text(leftLines, margin + padX, y + 4.4);
  doc.text(rightLines, margin + halfW + padX, y + 4.4);
  return y + rowH;
}

interface FieldCellSpec {
  label: string;
  value?: string | number | null;
  emptyMode?: 'line' | 'date' | 'time';
  fallback?: string;
}

function drawFieldSplitRow(
  doc: jsPDF,
  margin: number,
  contentWidth: number,
  y: number,
  left: FieldCellSpec,
  right: FieldCellSpec | null
): number {
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const padX = 2.5;
  const lineH = 4.2;

  const prepareCell = (cell: FieldCellSpec, cellWidth: number) => {
    const cleaned = cleanFieldValue(cell.value);
    if (cleaned) {
      const fullText = `${cell.label}: ${cleaned}`;
      return {
        lines: doc.splitTextToSize(fullText, cellWidth - padX * 2) as string[],
        drawLineLabel: null as string | null,
      };
    }
    if (cell.emptyMode === 'date') {
      return {
        lines: [`${cell.label}: ____/____/______`],
        drawLineLabel: null as string | null,
      };
    }
    if (cell.emptyMode === 'time') {
      return {
        lines: [`${cell.label}: ____:____`],
        drawLineLabel: null as string | null,
      };
    }
    if (cell.emptyMode === 'line') {
      const labelPrefix = `${cell.label}: `;
      return {
        lines: [labelPrefix],
        drawLineLabel: labelPrefix,
      };
    }
    const fullText = `${cell.label}: ${cell.fallback ?? 'Não informado'}`;
    return {
      lines: doc.splitTextToSize(fullText, cellWidth - padX * 2) as string[],
      drawLineLabel: null as string | null,
    };
  };

  const renderCell = (
    x: number,
    cellW: number,
    rowH: number,
    prepared: { lines: string[]; drawLineLabel: string | null }
  ) => {
    doc.setDrawColor(130);
    doc.setLineWidth(0.3);
    doc.rect(x, y, cellW, rowH);
    doc.setTextColor(0);
    if (prepared.drawLineLabel) {
      doc.text(prepared.drawLineLabel, x + padX, y + 4.8);
      const labelWidth = doc.getTextWidth(prepared.drawLineLabel);
      const lineStartX = x + padX + labelWidth;
      const lineEndX = x + cellW - padX - 1;
      if (lineEndX > lineStartX + 4) {
        doc.setDrawColor(80);
        doc.setLineWidth(0.25);
        doc.line(lineStartX, y + 5.1, lineEndX, y + 5.1);
      }
    } else {
      doc.text(prepared.lines, x + padX, y + 4.8);
    }
  };

  if (right === null) {
    const prep = prepareCell(left, contentWidth);
    const rowH = Math.max(7.2, prep.lines.length * lineH + 3);
    renderCell(margin, contentWidth, rowH, prep);
    return y + rowH;
  }

  const halfW = contentWidth / 2;
  const leftPrep = prepareCell(left, halfW);
  const rightPrep = prepareCell(right, halfW);
  const maxLines = Math.max(leftPrep.lines.length, rightPrep.lines.length, 1);
  const rowH = Math.max(7.2, maxLines * lineH + 3);

  renderCell(margin, halfW, rowH, leftPrep);
  renderCell(margin + halfW, halfW, rowH, rightPrep);
  return y + rowH;
}

function drawFooter(doc: jsPDF, margin: number, contentWidth: number, orgTitle: string) {
  const pageHeight = doc.internal.pageSize.getHeight();
  const footerY = pageHeight - 18;
  doc.setDrawColor(0);
  doc.setLineWidth(0.3);
  doc.line(margin, footerY, margin + contentWidth, footerY);
  const centerX = margin + contentWidth / 2;
  doc.setTextColor(0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text(orgTitle, centerX, footerY + 4, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.text(
    'Av. Cônego Luíz Walter Hanquet, 151 Jardim, Camaquã - RS, 96180-000',
    centerX,
    footerY + 8,
    { align: 'center' }
  );
  doc.text(
    'Email: sim.agricultura.camaqua@gmail.com - Tel/Whats: (51) 99544-2158',
    centerX,
    footerY + 12,
    { align: 'center' }
  );
}

export interface RequisicaoPdfInput {
  numero: number | string;
  tipo_analise: string;
  estabelecimento_nome: string;
  estabelecimento_numero_sim?: string | null;
  estabelecimento_cnpj_cpf?: string | null;
  estabelecimento_endereco?: string | null;
  produto_nome?: string | null;
  data_producao_lote?: string | null;
  data_validade_formatada: string;
  data_coleta_formatada: string;
  hora_coleta?: string | null;
  temp_produto?: string | null;
  temp_ambiente?: string | null;
  mes_referencia?: string | null;
  numero_lacre?: string | null;
  observacoes?: string | null;
  medicoesMicro: string[];
  medicoesFisico: string[];
}

export async function generateRequisicaoPdfBlob(
  data: RequisicaoPdfInput
): Promise<{ blob: Blob; filename: string }> {
  const [leftLogo, rightLogo] = await Promise.all([
    loadImageAsDataUrl(BRASAO_CAMAQUA_URL),
    loadImageAsDataUrl(BRASAO_SIM_URL),
  ]);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 12;
  const contentWidth = pageWidth - margin * 2;
  const maxBodyY = pageHeight - 24;

  const ensureSpace = (currentY: number, neededH: number): number => {
    if (currentY + neededH > maxBodyY) {
      drawFooter(doc, margin, contentWidth, 'SECRETARIA MUNICIPAL DE DESENVOLVIMENTO RURAL');
      doc.addPage();
      return 14;
    }
    return currentY;
  };

  let y = drawOfficialHeader(doc, margin, contentWidth, 12, leftLogo, rightLogo);

  const tituloOficial =
    data.tipo_analise === 'AGUA'
      ? 'REQUISIÇÃO PARA ANÁLISE OFICIAL DE ÁGUA'
      : 'REQUISIÇÃO PARA ANÁLISE OFICIAL DE PRODUTOS';

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(tituloOficial, pageWidth / 2, y + 2, { align: 'center' });
  doc.setFontSize(10);
  doc.text(`Requisição Nº ${data.numero}`, pageWidth / 2, y + 7.5, { align: 'center' });
  y += 12;

  // Dados do Estabelecimento
  y = ensureSpace(y, 26);
  y = drawSectionHeader(doc, margin, contentWidth, y, 'DADOS DO ESTABELECIMENTO');
  y = drawSplitRow(
    doc,
    margin,
    contentWidth,
    y,
    `SIM: ${safeStr(data.estabelecimento_numero_sim, 'Não informado')}`,
    `CNPJ/CPF: ${safeStr(data.estabelecimento_cnpj_cpf, 'Não informado')}`
  );
  y = drawSplitRow(
    doc,
    margin,
    contentWidth,
    y,
    `ESTABELECIMENTO: ${safeStr(data.estabelecimento_nome, 'Não informado')}`,
    null
  );
  y = drawSplitRow(
    doc,
    margin,
    contentWidth,
    y,
    `ENDEREÇO: ${safeStr(data.estabelecimento_endereco, 'Não informado')}`,
    null
  );
  y += 3;

  // Dados da Amostra (Produto)
  if (data.tipo_analise !== 'AGUA') {
    y = ensureSpace(y, 24);
    y = drawSectionHeader(doc, margin, contentWidth, y, 'DADOS DA AMOSTRA (PRODUTO)');
    y = drawFieldSplitRow(
      doc,
      margin,
      contentWidth,
      y,
      { label: 'PRODUTO COLETADO', value: data.produto_nome, fallback: 'Não informado' },
      { label: 'LOTE', value: data.data_producao_lote, emptyMode: 'line' }
    );
    y = drawFieldSplitRow(
      doc,
      margin,
      contentWidth,
      y,
      { label: 'DATA DE PRODUÇÃO', value: data.data_producao_lote, emptyMode: 'date' },
      { label: 'DATA DE VALIDADE', value: data.data_validade_formatada, emptyMode: 'date' }
    );
    y += 3;
  }

  // Dados da Coleta
  y = ensureSpace(y, 28);
  y = drawSectionHeader(doc, margin, contentWidth, y, 'DADOS DA COLETA');
  y = drawFieldSplitRow(
    doc,
    margin,
    contentWidth,
    y,
    { label: 'DATA DA COLETA', value: data.data_coleta_formatada, emptyMode: 'date' },
    { label: 'HORA DA COLETA', value: data.hora_coleta, emptyMode: 'time' }
  );
  y = drawFieldSplitRow(
    doc,
    margin,
    contentWidth,
    y,
    { label: 'TEMP. PRODUTO (°C)', value: data.temp_produto, emptyMode: 'line' },
    { label: 'TEMP. AMBIENTE (°C)', value: data.temp_ambiente, emptyMode: 'line' }
  );
  y = drawFieldSplitRow(
    doc,
    margin,
    contentWidth,
    y,
    { label: 'MÊS DE REFERÊNCIA', value: data.mes_referencia, emptyMode: 'line' },
    { label: 'Nº DO LACRE', value: data.numero_lacre, emptyMode: 'line' }
  );
  y += 3;

  // Análises Solicitadas
  if (data.medicoesMicro.length > 0 || data.medicoesFisico.length > 0) {
    y = ensureSpace(y, 24);
    y = drawSectionHeader(doc, margin, contentWidth, y, 'ANÁLISES SOLICITADAS');

    const startBoxY = y;
    let innerY = y + 5;
    const colW = (contentWidth - 8) / 2;

    const renderGroup = (title: string, items: string[]) => {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.text(title, margin + 3, innerY);
      innerY += 4.5;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);

      for (let i = 0; i < items.length; i += 2) {
        const leftItem = `(X) ${items[i]}`;
        const rightItem = items[i + 1] ? `(X) ${items[i + 1]}` : '';
        const lLines = doc.splitTextToSize(leftItem, colW) as string[];
        const rLines = rightItem ? (doc.splitTextToSize(rightItem, colW) as string[]) : [];
        const linesCount = Math.max(lLines.length, rLines.length, 1);

        if (innerY + linesCount * 4 > maxBodyY) {
          doc.setDrawColor(130);
          doc.setLineWidth(0.3);
          doc.rect(margin, startBoxY, contentWidth, innerY - startBoxY);
          drawFooter(doc, margin, contentWidth, 'SECRETARIA MUNICIPAL DE DESENVOLVIMENTO RURAL');
          doc.addPage();
          innerY = 16;
        }

        doc.text(lLines, margin + 3, innerY);
        if (rLines.length > 0) {
          doc.text(rLines, margin + 3 + colW + 2, innerY);
        }
        innerY += linesCount * 4 + 0.5;
      }
      innerY += 2;
    };

    if (data.medicoesMicro.length > 0) {
      renderGroup('MICROBIOLÓGICAS', data.medicoesMicro);
    }
    if (data.medicoesFisico.length > 0) {
      renderGroup('FÍSICO-QUÍMICAS', data.medicoesFisico);
    }

    doc.setDrawColor(130);
    doc.setLineWidth(0.3);
    doc.rect(margin, startBoxY, contentWidth, Math.max(8, innerY - startBoxY));
    y = innerY + 3;
  }

  // Observações
  y = ensureSpace(y, 28);
  y = drawSectionHeader(doc, margin, contentWidth, y, 'OBSERVAÇÕES');
  const obsClean = cleanFieldValue(data.observacoes);
  if (obsClean && obsClean.toLowerCase() !== 'nenhuma observação.') {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    const obsLines = doc.splitTextToSize(obsClean, contentWidth - 5) as string[];
    const obsH = Math.max(16, obsLines.length * 4.2 + 4);
    y = ensureSpace(y, obsH);
    doc.setDrawColor(130);
    doc.setLineWidth(0.3);
    doc.rect(margin, y, contentWidth, obsH);
    doc.text(obsLines, margin + 2.5, y + 4.5);
    y += obsH + 3;
  } else {
    const obsH = 22;
    y = ensureSpace(y, obsH);
    doc.setDrawColor(130);
    doc.setLineWidth(0.3);
    doc.rect(margin, y, contentWidth, obsH);
    doc.setDrawColor(150);
    doc.setLineWidth(0.2);
    for (let lineIdx = 1; lineIdx <= 3; lineIdx++) {
      const lineY = y + lineIdx * 6;
      doc.line(margin + 3, lineY, margin + contentWidth - 3, lineY);
    }
    y += obsH + 3;
  }

  // Assinaturas
  y = ensureSpace(y, 32);
  y = drawSectionHeader(doc, margin, contentWidth, y, 'ASSINATURAS');
  const sigH = 24;
  const halfW = contentWidth / 2;
  doc.setDrawColor(130);
  doc.setLineWidth(0.3);
  doc.rect(margin, y, halfW, sigH);
  doc.rect(margin + halfW, y, halfW, sigH);

  doc.setDrawColor(0);
  doc.line(margin + 12, y + 16, margin + halfW - 12, y + 16);
  doc.line(margin + halfW + 12, y + 16, margin + contentWidth - 12, y + 16);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('RESPONSÁVEL LEGAL', margin + halfW / 2, y + 20.5, { align: 'center' });
  doc.text('MÉDICO VETERINÁRIO OFICIAL', margin + halfW + halfW / 2, y + 20.5, { align: 'center' });

  drawFooter(doc, margin, contentWidth, 'SECRETARIA MUNICIPAL DE DESENVOLVIMENTO RURAL');
  const filename = `Requisicao_${sanitizeFilenamePart(data.numero)}.pdf`;
  const blob = doc.output('blob');
  return { blob, filename };
}

export async function generateRequisicaoPdf(data: RequisicaoPdfInput): Promise<void> {
  const { blob, filename } = await generateRequisicaoPdfBlob(data);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface RncPdfInput {
  rncNumero: number | string;
  ano: number | string;
  reqNumero: number | string;
  dataColetaFormatada: string;
  estabelecimentoNome?: string;
  estabelecimentoNumeroSim?: string | null;
  produtoNome?: string | null;
  dataProducaoLote?: string | null;
  descricao: string;
  acoes: string;
}

export async function generateRncPdfBlob(
  data: RncPdfInput
): Promise<{ blob: Blob; filename: string }> {
  const [leftLogo, rightLogo] = await Promise.all([
    loadImageAsDataUrl(BRASAO_CAMAQUA_URL),
    loadImageAsDataUrl(BRASAO_SIM_URL),
  ]);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 12;
  const contentWidth = pageWidth - margin * 2;
  const maxBodyY = pageHeight - 24;

  const ensureSpace = (currentY: number, neededH: number): number => {
    if (currentY + neededH > maxBodyY) {
      drawFooter(doc, margin, contentWidth, 'SECRETARIA MUNICIPAL DE AGRICULTURA E ABASTECIMENTO');
      doc.addPage();
      return 14;
    }
    return currentY;
  };

  let y = drawOfficialHeader(doc, margin, contentWidth, 12, leftLogo, rightLogo);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('RELATÓRIO DE NÃO CONFORMIDADE (RNC)', pageWidth / 2, y + 2, { align: 'center' });
  doc.setFontSize(11);
  doc.text(`Nº ${data.rncNumero}/${data.ano}`, pageWidth / 2, y + 8, { align: 'center' });
  y += 13;

  // 1. Identificação
  y = ensureSpace(y, 28);
  y = drawSectionHeader(doc, margin, contentWidth, y, '1. IDENTIFICAÇÃO');
  const drawLabelRow = (label: string, value: string) => {
    const labelW = 55;
    const valW = contentWidth - labelW;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    const lines = doc.splitTextToSize(value, valW - 5) as string[];
    const rowH = Math.max(7, lines.length * 4.2 + 2.8);
    y = ensureSpace(y, rowH);
    doc.setFillColor(248, 248, 248);
    doc.setDrawColor(130);
    doc.setLineWidth(0.3);
    doc.rect(margin, y, labelW, rowH, 'FD');
    doc.rect(margin + labelW, y, valW, rowH);
    doc.setFont('helvetica', 'bold');
    doc.text(label, margin + 2.5, y + 4.6);
    doc.setFont('helvetica', 'normal');
    doc.text(lines, margin + labelW + 2.5, y + 4.6);
    y += rowH;
  };

  drawLabelRow(
    'Requisição de Origem:',
    `Nº ${data.reqNumero} - Data da Coleta: ${safeStr(data.dataColetaFormatada, 'Não informado')}`
  );
  drawLabelRow(
    'Estabelecimento:',
    `${safeStr(data.estabelecimentoNome, 'Não informado')} (SIM: ${safeStr(data.estabelecimentoNumeroSim, 'Não informado')})`
  );
  drawLabelRow(
    'Produto / Amostra:',
    `${safeStr(data.produtoNome, 'Não informado')}${data.dataProducaoLote ? ` - Lote: ${data.dataProducaoLote}` : ''}`
  );
  y += 3;

  const drawTextSection = (title: string, body: string, fallback: string) => {
    y = ensureSpace(y, 24);
    y = drawSectionHeader(doc, margin, contentWidth, y, title);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    const lines = doc.splitTextToSize(safeStr(body, fallback), contentWidth - 5) as string[];
    const boxH = Math.max(24, lines.length * 4.3 + 5);
    y = ensureSpace(y, boxH);
    doc.setDrawColor(130);
    doc.setLineWidth(0.3);
    doc.rect(margin, y, contentWidth, boxH);
    doc.text(lines, margin + 2.5, y + 5);
    y += boxH + 3;
  };

  drawTextSection('2. DESCRIÇÃO DA NÃO CONFORMIDADE', data.descricao, 'Nenhuma descrição informada.');
  drawTextSection(
    '3. AÇÕES CORRETIVAS / PREVENTIVAS RECOMENDADAS',
    data.acoes,
    'Nenhuma ação registrada.'
  );

  // 4. Assinaturas
  y = ensureSpace(y, 38);
  y = drawSectionHeader(doc, margin, contentWidth, y, '4. ASSINATURAS');
  const sigH = 28;
  const halfW = contentWidth / 2;
  doc.setDrawColor(130);
  doc.setLineWidth(0.3);
  doc.rect(margin, y, halfW, sigH);
  doc.rect(margin + halfW, y, halfW, sigH);

  doc.setDrawColor(0);
  doc.line(margin + 12, y + 16, margin + halfW - 12, y + 16);
  doc.line(margin + halfW + 12, y + 16, margin + contentWidth - 12, y + 16);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('MÉDICO VETERINÁRIO OFICIAL', margin + halfW / 2, y + 20.5, { align: 'center' });
  doc.text('CIENTE DO ESTABELECIMENTO', margin + halfW + halfW / 2, y + 20.5, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text('Carimbo/Assinatura', margin + halfW / 2, y + 24.5, { align: 'center' });
  doc.text('Data: ____/____/______', margin + halfW + halfW / 2, y + 24.5, { align: 'center' });

  drawFooter(doc, margin, contentWidth, 'SECRETARIA MUNICIPAL DE AGRICULTURA E ABASTECIMENTO');
  const filename = `RNC_${sanitizeFilenamePart(data.rncNumero)}_Req_${sanitizeFilenamePart(
    data.reqNumero
  )}.pdf`;
  const blob = doc.output('blob');
  return { blob, filename };
}

export async function generateRncPdf(data: RncPdfInput): Promise<void> {
  const { blob, filename } = await generateRncPdfBlob(data);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
