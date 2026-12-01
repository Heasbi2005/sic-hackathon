import test from 'node:test';
import assert from 'node:assert';

test('Server Authentication and Inventory API verification', async (t) => {
  const baseUrl = 'http://localhost:3000';

  // 1. Check health / status without auth
  await t.test('Unauthenticated user receives 401 on protected inventory endpoints', async () => {
    const res = await fetch(`${baseUrl}/api/inventory/products`);
    assert.strictEqual(res.status, 401, 'Should return 401 when not logged in');
  });

  // 2. Test failed login
  await t.test('Login with wrong credentials fails with 401', async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'WrongPassword' }),
    });
    assert.strictEqual(res.status, 401);
    const data = await res.json();
    assert.strictEqual(data.success, false);
    assert.ok(data.error.includes('غير صحيحة'));
  });

  // 3. Test successful admin login
  let sessionCookie = '';
  await t.test('Admin logs in successfully and receives session cookie', async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'Admin@FMCG2026!' }),
    });
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.strictEqual(data.success, true);
    assert.strictEqual(data.user.username, 'admin');

    const setCookie = res.headers.get('set-cookie');
    assert.ok(setCookie, 'Should set HttpOnly session cookie');
    sessionCookie = setCookie.split(';')[0];
  });

  // 4. Test accessing products with session cookie
  await t.test('Authenticated user retrieves FMCG products list', async () => {
    const res = await fetch(`${baseUrl}/api/inventory/products`, {
      headers: { Cookie: sessionCookie },
    });
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.strictEqual(data.success, true);
    assert.ok(Array.isArray(data.products));
    assert.ok(data.products.length >= 5, 'Should contain seeded FMCG items');

    // Verify FMCG items
    const hohoz = data.products.find((p: any) => p.name.includes('هوهوز'));
    assert.ok(hohoz, 'Should contain Edita Hohos cake product');
    assert.strictEqual(hohoz.brand, 'إيديتا');
    assert.ok(hohoz.piecesPerCarton > 0, 'Pieces per carton must be positive');
  });

  // 5. Test Barcode lookup
  await t.test('Lookup barcode endpoint retrieves correct product', async () => {
    const res = await fetch(`${baseUrl}/api/inventory/barcode/6221001010111`, {
      headers: { Cookie: sessionCookie },
    });
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.strictEqual(data.found, true);
    assert.ok(data.product.name.includes('هوهوز'));
  });

  // 6. Test Recording Customer Return (Damaged -> Quarantined, does not increase saleable quantity)
  await t.test('Customer return with damaged disposition updates damagedQuantity without inflating saleable stock', async () => {
    // Get product before return
    const prodRes = await fetch(`${baseUrl}/api/inventory/barcode/6221001010111`, {
      headers: { Cookie: sessionCookie },
    });
    const { product: prodBefore } = await prodRes.json();
    const prevSaleable = prodBefore.quantity;
    const prevDamaged = prodBefore.damagedQuantity || 0;

    // Record return of 6 damaged pieces
    const retRes = await fetch(`${baseUrl}/api/inventory/returns/customer`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sessionCookie,
      },
      body: JSON.stringify({
        productId: prodBefore.id,
        quantity: 6,
        party: 'سوبرماركت أولاد رجب - فيصل',
        reason: 'كرتونة مفرومة أثناء النقل',
        disposition: 'damaged',
        originalReference: 'فاتورة #INV-9901',
      }),
    });
    assert.strictEqual(retRes.status, 200);
    const retData = await retRes.json();
    assert.strictEqual(retData.success, true);

    // Verify product state
    const afterRes = await fetch(`${baseUrl}/api/inventory/barcode/6221001010111`, {
      headers: { Cookie: sessionCookie },
    });
    const { product: prodAfter } = await afterRes.json();

    assert.strictEqual(
      prodAfter.quantity,
      prevSaleable,
      'Saleable quantity MUST NOT increase when return is damaged'
    );
    assert.strictEqual(
      prodAfter.damagedQuantity,
      prevDamaged + 6,
      'Damaged quantity MUST increase by returned amount'
    );
  });

  // 7. Test Viewer Login and Role-Based Access Control (RBAC)
  let viewerCookie = '';
  await t.test('Viewer logs in and receives viewer role credentials', async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'viewer', password: 'Viewer@2026!' }),
    });
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.strictEqual(data.success, true);
    assert.strictEqual(data.user.role, 'viewer');
    assert.strictEqual(data.user.username, 'viewer');

    const setCookie = res.headers.get('set-cookie');
    assert.ok(setCookie);
    viewerCookie = setCookie.split(';')[0];
  });

  // 8. Test Viewer CAN read products and analytics
  await t.test('Viewer can read inventory and analytics without error', async () => {
    const prodRes = await fetch(`${baseUrl}/api/inventory/products`, {
      headers: { Cookie: viewerCookie },
    });
    assert.strictEqual(prodRes.status, 200);

    const analyticsRes = await fetch(`${baseUrl}/api/inventory/analytics?period=month`, {
      headers: { Cookie: viewerCookie },
    });
    assert.strictEqual(analyticsRes.status, 200);
    const analyticsData = await analyticsRes.json();
    assert.strictEqual(analyticsData.success, true);
    assert.ok(typeof analyticsData.summary.totalRevenue === 'number');
    assert.ok(Array.isArray(analyticsData.topSellingProducts));
  });

  // 9. Test Viewer CANNOT perform mutations (Strict 403 Forbidden enforcement)
  await t.test('Viewer receives 403 Forbidden when attempting to add product', async () => {
    const res = await fetch(`${baseUrl}/api/inventory/products`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: viewerCookie,
      },
      body: JSON.stringify({
        name: 'منتج غير مصرح به',
        code: 'UNAUTH-01',
        costPrice: 10,
        salePrice: 15,
        quantity: 50,
      }),
    });
    assert.strictEqual(res.status, 403, 'Must reject viewer write attempt with 403');
    const data = await res.json();
    assert.strictEqual(data.success, false);
    assert.ok(data.error.includes('مدير النظام'));
  });

  await t.test('Viewer receives 403 Forbidden when attempting stock receiving', async () => {
    const res = await fetch(`${baseUrl}/api/inventory/stock-in`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: viewerCookie,
      },
      body: JSON.stringify({
        productId: 'any-id',
        quantity: 10,
        reference: 'REC-001',
      }),
    });
    assert.strictEqual(res.status, 403);
  });

  // 10. Test Admin can add custom company / brand with duplicate check
  await t.test('Admin can add a new custom company and prevents duplicate names', async () => {
    const uniqueName = `شركة توابل البركة ${Date.now()}`;
    const addRes = await fetch(`${baseUrl}/api/inventory/companies`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sessionCookie,
      },
      body: JSON.stringify({
        name: uniqueName,
        category: 'معلبات ومواد غذائية',
        active: true,
      }),
    });
    assert.ok(addRes.status === 200 || addRes.status === 201, 'Should return 200 or 201 on company creation');
    const addData = await addRes.json();
    assert.strictEqual(addData.success, true);
    assert.strictEqual(addData.company.name, uniqueName);

    // Duplicate test
    const dupRes = await fetch(`${baseUrl}/api/inventory/companies`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sessionCookie,
      },
      body: JSON.stringify({
        name: uniqueName,
        category: 'معلبات ومواد غذائية',
      }),
    });
    assert.strictEqual(dupRes.status, 400);
    const dupData = await dupRes.json();
    assert.ok(dupData.error.includes('مسجل بالفعل') || dupData.error.includes('موجود'));
  });

  // 11. Test Google Sheets Health Check diagnostics
  await t.test('Google Sheets health endpoint returns structured status without leaking secrets', async () => {
    const res = await fetch(`${baseUrl}/api/integrations/sheets/health`, {
      headers: { Cookie: sessionCookie },
    });
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.strictEqual(data.success, true);
    assert.strictEqual(typeof data.health.connected, 'boolean');
    assert.ok(data.health.currentSource.includes('المحلية'));
    assert.ok(Array.isArray(data.health.details), 'Should provide diagnostic details');
    assert.ok(!JSON.stringify(data).includes('private_key_secret'), 'Must never leak raw private keys');
  });

  await t.test('Google Workspace status endpoint returns 14 sheets architecture and subfolders', async () => {
    const res = await fetch(`${baseUrl}/api/workspace/status`, {
      headers: { Cookie: sessionCookie },
    });
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.strictEqual(data.success, true);
    assert.ok(data.status, 'Workspace status should be present');
    assert.strictEqual(data.status.spreadsheetName, 'Inventory Management System - Database');
    assert.ok(Array.isArray(data.status.sheets), 'Should include worksheets list');
    assert.strictEqual(data.status.sheets.length, 14, 'Must have exactly 14 worksheets');
  });

  await t.test('Audit logs endpoint returns recorded operational history', async () => {
    const res = await fetch(`${baseUrl}/api/inventory/audit-logs`, {
      headers: { Cookie: sessionCookie },
    });
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.strictEqual(data.success, true);
    assert.ok(Array.isArray(data.logs), 'Should return logs array');
  });

  await t.test('Viewer receives 403 Forbidden when attempting workspace initialization or backup', async () => {
    const res = await fetch(`${baseUrl}/api/workspace/init`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: viewerCookie,
      },
      body: JSON.stringify({ googleToken: 'mock-token' }),
    });
    assert.strictEqual(res.status, 403, 'Viewer should be forbidden from mutating workspace');
  });

  // 16. Multi-Item Stock Issuing Invoice with 3 Products & Additional Charges
  let createdStockOutInvoiceId = '';
  let prodA: any = null;
  let prodB: any = null;
  let prodC: any = null;

  await t.test('Multi-product stock issuing invoice creates single invoice with 3 items, applies discounts, and updates inventory', async () => {
    // Fetch products list with sufficient available stock
    const prodRes = await fetch(`${baseUrl}/api/inventory/products`, {
      headers: { Cookie: sessionCookie },
    });
    const { products } = await prodRes.json();
    const inStockProds = products.filter((p: any) => p.quantity >= 10);
    assert.ok(inStockProds.length >= 3, 'Must have at least 3 products with quantity >= 10');
    prodA = inStockProds[0];
    prodB = inStockProds[1];
    prodC = inStockProds[2];

    const prevQtyA = prodA.quantity;
    const prevQtyB = prodB.quantity;
    const prevQtyC = prodC.quantity;

    // Issue invoice with 3 products
    const issueRes = await fetch(`${baseUrl}/api/inventory/stock-out-invoices`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sessionCookie,
      },
      body: JSON.stringify({
        customerName: 'سوبرماركت كارفور المعادي',
        date: new Date().toISOString(),
        paymentStatus: 'paid',
        items: [
          {
            productId: prodA.id,
            pieces: 5,
            originalUnitPrice: 100,
            discountType: 'percentage',
            discountValue: 5, // 5% discount -> net 95
          },
          {
            productId: prodB.id,
            pieces: 4,
            originalUnitPrice: 50,
            discountType: 'percentage',
            discountValue: 10, // 10% discount -> net 45
          },
          {
            productId: prodC.id,
            pieces: 2,
            originalUnitPrice: 200,
            discountType: 'percentage',
            discountValue: 0, // 0% discount -> net 200
          },
        ],
        additionalCharges: 50, // Shipping fee
        notes: 'إذن صرف بضاعة مجمع لفروع القاهرة',
      }),
    });

    assert.strictEqual(issueRes.status, 201, 'Should create stock out invoice with 201 Created');
    const issueData = await issueRes.json();
    assert.strictEqual(issueData.success, true);
    assert.ok(issueData.invoice);
    createdStockOutInvoiceId = issueData.invoice.id;

    // Verify invoice totals
    // Item 1: 5 * 100 = 500 gross, 25 disc, 475 net
    // Item 2: 4 * 50 = 200 gross, 20 disc, 180 net
    // Item 3: 2 * 200 = 400 gross, 0 disc, 400 net
    // Subtotal = 1100, Total Discount = 45, Net Items = 1055 + 50 shipping = 1105
    assert.strictEqual(issueData.invoice.subtotal, 1100);
    assert.strictEqual(issueData.invoice.totalDiscount, 45);
    assert.strictEqual(issueData.invoice.additionalCharges, 50);
    assert.strictEqual(issueData.invoice.netTotal, 1105);
    assert.strictEqual(issueData.invoice.items.length, 3);

    // Verify inventory quantities decreased accurately
    const afterRes = await fetch(`${baseUrl}/api/inventory/products`, {
      headers: { Cookie: sessionCookie },
    });
    const { products: updatedProds } = await afterRes.json();
    const curA = updatedProds.find((p: any) => p.id === prodA.id);
    const curB = updatedProds.find((p: any) => p.id === prodB.id);
    const curC = updatedProds.find((p: any) => p.id === prodC.id);

    assert.strictEqual(curA.quantity, prevQtyA - 5, 'Product A stock must decrease by 5');
    assert.strictEqual(curB.quantity, prevQtyB - 4, 'Product B stock must decrease by 4');
    assert.strictEqual(curC.quantity, prevQtyC - 2, 'Product C stock must decrease by 2');
  });

  // 17. Overdraft Prevention on Stock Issuing
  await t.test('Stock issuing invoice rejects overdraft when quantity exceeds available sellable stock', async () => {
    const issueRes = await fetch(`${baseUrl}/api/inventory/stock-out-invoices`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sessionCookie,
      },
      body: JSON.stringify({
        customerName: 'سوبرماركت التوحيد',
        items: [
          {
            productId: prodA.id,
            pieces: 9999999, // Exceeds available stock
            originalUnitPrice: 100,
          },
        ],
      }),
    });

    assert.strictEqual(issueRes.status, 400, 'Should reject overdraft with 400 Bad Request');
    const data = await issueRes.json();
    assert.strictEqual(data.success, false);
    assert.ok(data.error.includes('غير كافٍ') || data.error.includes('المتاح'));
  });

  // 18. Preserve Purchase Discounts & Verify Product Price Modification Does Not Alter Past Invoices
  let createdPurchaseInvoiceId = '';
  let purchaseLineItemId = '';

  await t.test('Purchase invoice preserves original unit price and discount, unaffected by future catalog price edits', async () => {
    // 1. Create a purchase invoice with 10 units at 100 EGP with 5% discount (net 95)
    const purchRes = await fetch(`${baseUrl}/api/inventory/purchase-invoices`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sessionCookie,
      },
      body: JSON.stringify({
        supplierName: 'شركة إيديتا للصناعات الغذائية',
        invoiceNumber: `PURCH-${Date.now()}`,
        items: [
          {
            productId: prodA.id,
            productCode: prodA.code,
            productName: prodA.name,
            pieces: 10,
            cartons: 1,
            unitCost: 95,
            originalUnitPrice: 100,
            discountType: 'percentage',
            discountValue: 5,
            discountPercentage: 5,
            discountAmount: 50,
            netUnitPrice: 95,
            totalBeforeDiscount: 1000,
            totalDiscount: 50,
            netLineTotal: 950,
          },
        ],
        subtotalGross: 1000,
        totalDiscounts: 50,
        netTotal: 950,
      }),
    });

    assert.strictEqual(purchRes.status, 201);
    const purchData = await purchRes.json();
    assert.strictEqual(purchData.success, true);
    assert.ok(purchData.invoice);
    createdPurchaseInvoiceId = purchData.invoice.id;
    purchaseLineItemId = purchData.invoice.items[0].id;

    assert.strictEqual(purchData.invoice.items[0].originalUnitPrice, 100);
    assert.strictEqual(purchData.invoice.items[0].discountPercentage, 5);
    assert.strictEqual(purchData.invoice.items[0].netUnitPrice, 95);

    // 2. Now simulate catalog price change: edit Product A costPrice to 180 EGP
    const updateRes = await fetch(`${baseUrl}/api/inventory/products/${prodA.id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sessionCookie,
      },
      body: JSON.stringify({
        costPrice: 180,
      }),
    });
    assert.strictEqual(updateRes.status, 200);

    // 3. Re-fetch historical purchase invoice and verify original price and discount remain unchanged
    const histRes = await fetch(`${baseUrl}/api/inventory/purchase-invoices`, {
      headers: { Cookie: sessionCookie },
    });
    const { invoices } = await histRes.json();
    const storedInv = invoices.find((inv: any) => inv.id === createdPurchaseInvoiceId);
    assert.ok(storedInv, 'Historical invoice must exist');
    const storedItem = storedInv.items[0];

    assert.strictEqual(
      storedItem.originalUnitPrice,
      100,
      'Original unit price MUST be preserved at 100 EGP even after product catalog price changed to 180 EGP'
    );
    assert.strictEqual(
      storedItem.discountPercentage,
      5,
      'Original discount percentage MUST be preserved at 5%'
    );
    assert.strictEqual(
      storedItem.netUnitPrice,
      95,
      'Net unit price MUST remain 95 EGP'
    );
  });

  // 19. Supplier Return Preserves Original Purchase Discount & Rate
  await t.test('Supplier return linked to purchase invoice item retrieves preserved purchase terms and enforces unreturned quantity', async () => {
    // Return 4 pieces out of 10 from the purchase invoice
    const retRes = await fetch(`${baseUrl}/api/inventory/returns/supplier`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sessionCookie,
      },
      body: JSON.stringify({
        productId: prodA.id,
        quantity: 4,
        supplierName: 'شركة إيديتا للصناعات الغذائية',
        reason: 'صلاحية قريبة - استرجاع للشركة',
        originalInvoiceId: createdPurchaseInvoiceId,
        originalItemId: purchaseLineItemId,
        originalReference: 'PURCH-TEST',
      }),
    });

    assert.strictEqual(retRes.status, 200);
    const retData = await retRes.json();
    assert.strictEqual(retData.success, true);
    assert.ok(retData.returnRecord);

    // Verify preserved return rates
    // Original: 100 EGP with 5% discount -> net refund rate = 95 EGP
    // Total refund = 4 * 95 = 380 EGP
    assert.strictEqual(retData.returnRecord.originalUnitPrice, 100);
    assert.strictEqual(retData.returnRecord.originalDiscountPercent, 5);
    assert.strictEqual(retData.returnRecord.netRefundUnitRate, 95);
    assert.strictEqual(retData.returnRecord.totalRefundAmount, 380);

    // Verify invoice item returnedQuantity was incremented to 4
    const histRes = await fetch(`${baseUrl}/api/inventory/purchase-invoices`, {
      headers: { Cookie: sessionCookie },
    });
    const { invoices } = await histRes.json();
    const updatedInv = invoices.find((inv: any) => inv.id === createdPurchaseInvoiceId);
    assert.strictEqual(updatedInv.items[0].returnedQuantity, 4);

    // Attempting to return 8 more pieces (only 6 remain unreturned: 10 - 4 = 6)
    const excessRes = await fetch(`${baseUrl}/api/inventory/returns/supplier`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sessionCookie,
      },
      body: JSON.stringify({
        productId: prodA.id,
        quantity: 8,
        supplierName: 'شركة إيديتا للصناعات الغذائية',
        reason: 'محاولة إرجاع كمية زائدة',
        originalInvoiceId: createdPurchaseInvoiceId,
        originalItemId: purchaseLineItemId,
      }),
    });

    assert.strictEqual(excessRes.status, 400, 'Must reject return exceeding remaining unreturned quantity');
    const excessData = await excessRes.json();
    assert.strictEqual(excessData.success, false);
    assert.ok(excessData.error.includes('المتبقي') || excessData.error.includes('تتجاوز'));
  });

  // 20. Customer Return Linked to Stock Out Invoice (Preserved Sale Terms & Condition Handling)
  await t.test('Customer return linked to stock out invoice preserves sold rate, updates returnedQuantity, and handles damaged vs resaleable', async () => {
    // Fetch stock out invoice created earlier
    const stockOutRes = await fetch(`${baseUrl}/api/inventory/stock-out-invoices/${createdStockOutInvoiceId}`, {
      headers: { Cookie: sessionCookie },
    });
    const { invoice: stockOutInv } = await stockOutRes.json();
    const itemA = stockOutInv.items[0]; // Sold 5 pieces, orig unit 100, 5% disc, net 95

    // Get current product stock
    const prodBeforeRes = await fetch(`${baseUrl}/api/inventory/products/${prodA.id}`, {
      headers: { Cookie: sessionCookie },
    });
    const { product: prodBefore } = await prodBeforeRes.json();
    const initialSellable = prodBefore.quantity;
    const initialDamaged = prodBefore.damagedQuantity || 0;

    // 1. Return 2 pieces in resaleable condition
    const retResaleable = await fetch(`${baseUrl}/api/inventory/returns/customer`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sessionCookie,
      },
      body: JSON.stringify({
        productId: prodA.id,
        quantity: 2,
        party: 'سوبرماركت كارفور المعادي',
        reason: 'فائض طلب العميل بحالة المصنع',
        disposition: 'resaleable',
        originalInvoiceId: createdStockOutInvoiceId,
        originalItemId: itemA.id,
        originalReference: stockOutInv.invoiceNumber,
      }),
    });

    assert.strictEqual(retResaleable.status, 200);
    const dataResaleable = await retResaleable.json();
    assert.strictEqual(dataResaleable.success, true);
    assert.strictEqual(dataResaleable.returnRecord.netRefundUnitRate, 95);
    assert.strictEqual(dataResaleable.returnRecord.totalRefundAmount, 190); // 2 * 95 = 190 EGP

    // Resaleable condition must increase sellable quantity
    const afterResaleableRes = await fetch(`${baseUrl}/api/inventory/products/${prodA.id}`, {
      headers: { Cookie: sessionCookie },
    });
    const { product: prodAfterResaleable } = await afterResaleableRes.json();
    assert.strictEqual(prodAfterResaleable.quantity, initialSellable + 2);

    // 2. Return 1 piece in damaged condition
    const retDamaged = await fetch(`${baseUrl}/api/inventory/returns/customer`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sessionCookie,
      },
      body: JSON.stringify({
        productId: prodA.id,
        quantity: 1,
        party: 'سوبرماركت كارفور المعادي',
        reason: 'تلف كرتونة أثناء العرض',
        disposition: 'damaged',
        originalInvoiceId: createdStockOutInvoiceId,
        originalItemId: itemA.id,
        originalReference: stockOutInv.invoiceNumber,
      }),
    });

    assert.strictEqual(retDamaged.status, 200);

    // Damaged condition must update damagedQuantity without increasing sellable quantity
    const afterDamagedRes = await fetch(`${baseUrl}/api/inventory/products/${prodA.id}`, {
      headers: { Cookie: sessionCookie },
    });
    const { product: prodAfterDamaged } = await afterDamagedRes.json();
    assert.strictEqual(
      prodAfterDamaged.quantity,
      initialSellable + 2,
      'Sellable quantity must NOT increase for damaged return'
    );
    assert.strictEqual(
      prodAfterDamaged.damagedQuantity,
      initialDamaged + 1,
      'Damaged quantity must increase by 1'
    );

    // Total returned now is 2 + 1 = 3 out of 5 sold. Remaining returnable is 2.
    // Attempting to return 4 pieces must fail
    const excessCustRes = await fetch(`${baseUrl}/api/inventory/returns/customer`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sessionCookie,
      },
      body: JSON.stringify({
        productId: prodA.id,
        quantity: 4,
        party: 'سوبرماركت كارفور المعادي',
        reason: 'محاولة إرجاع كمية تفوق المنصرف',
        disposition: 'resaleable',
        originalInvoiceId: createdStockOutInvoiceId,
        originalItemId: itemA.id,
      }),
    });

    assert.strictEqual(excessCustRes.status, 400);
    const excessCustData = await excessCustRes.json();
    assert.strictEqual(excessCustData.success, false);
    assert.ok(excessCustData.error.includes('المتبقي') || excessCustData.error.includes('تتجاوز'));
  });
});

