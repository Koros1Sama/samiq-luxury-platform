import { OrderRecord } from '@/core/db/store';
import { ProductCardData } from '@/themes/contract';

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '').replace(/\r?\n/g, ' ');
  if (/[",]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadCsvFile(filename: string, headers: string[], rows: unknown[][]): void {
  const csvLines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  // UTF-8 BOM ensures Arabic text renders cleanly when opened directly in Microsoft Excel
  const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportOrdersToCsv(orders: OrderRecord[]): void {
  const headers = [
    'رقم الطلب',
    'العميل',
    'الهاتف',
    'المدينة',
    'العنوان',
    'المنتجات',
    'الإجمالي',
    'العملة',
    'طريقة الدفع',
    'الحالة',
    'تاريخ الطلب',
  ];

  const rows = orders.map((o) => [
    o.orderNumber,
    o.customerName,
    o.customerPhone,
    o.city,
    o.address,
    (o.items || []).map((i) => `${i.title} x${i.quantity}`).join(' | '),
    o.totalYer,
    o.currency || 'YER',
    o.paymentMethod,
    o.status,
    o.createdAt,
  ]);

  downloadCsvFile(`samiq-orders-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
}

export function exportProductsToCsv(products: ProductCardData[]): void {
  const headers = [
    'المعرف',
    'SKU',
    'الاسم',
    'العلامة',
    'القسم',
    'السعر (YER)',
    'السعر (SAR)',
    'السعر (USD)',
    'التكلفة (YER)',
    'المخزون',
    'الحالة',
  ];

  const rows = products.map((p) => [
    p.id,
    p.sku || '',
    p.title,
    p.brand,
    p.categorySlug,
    p.prices?.YER ?? 0,
    p.prices?.SAR ?? 0,
    p.prices?.USD ?? 0,
    p.costPriceYer ?? 0,
    p.stockQuantity ?? 0,
    p.visibilityStatus || (p.isPublished === false ? 'warehouse_only' : 'published'),
  ]);

  downloadCsvFile(`samiq-products-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
}
