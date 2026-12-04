#!/usr/bin/env python3
"""
AVMF -> CTMS export.  Writes one CSV per CTMS table, a data-quality report and a manifest.

SETUP (once):   pip install "psycopg[binary]"
RUN:            set DATABASE_URL to your Supabase *direct* connection string (Project Settings -> Database)
                python export_ctms.py --out ctms_2026-12-04
OPTIONS:        --format questionnaire   column names exactly as in the MFI questionnaire (default)
                --format dictionary      Account and Transaction use the CTMS Data Field Dictionary names/order
                                         (the other four tables have no dictionary source and stay as questionnaire)
                --from 2026-01-01 --to 2026-12-31   limits the Transaction and Feature files by transaction date

Run this only on a trusted machine. The files contain personal data (names, Fayda IDs, phone numbers).
The database role must be able to read the ctms_* views; the public anon/authenticated roles cannot, by design.
"""
import argparse, csv, io, os, sys, json, datetime, re

try:
    import psycopg
except ImportError:
    sys.exit('Missing driver. Run:  pip install "psycopg[binary]"')

VIEWS = {  # CTMS table -> (view, date column used by --from/--to)
    'account':    ('ctms_account_v', None),
    'individual': ('ctms_individual_customer_v', None),
    'corporate':  ('ctms_corporate_customer_v', None),
    'related':    ('ctms_related_party_v', None),
    'transaction':('ctms_transaction_v', 'transaction_date_time'),
    'feature':    ('ctms_feature_v', 'posting_date'),
}
# questionnaire column -> dictionary field name, where the two do not match once case, "_", "/" and spaces are ignored
OVERRIDES_ACCOUNT = {'customer_id': 'customerId/Fayda_id', 'account_comments': 'accomments'}
OVERRIDES_TXN = {'customer_id': 'FAYDA_ID', 'transaction_id': 'Transaction_Reference'}
# Field order and names from the CTMS Data Field Dictionary (Account: 42 fields, Transaction: 45 fields)
DICT_ACCOUNT = ['account_number','customerId/Fayda_id','acctName','acctCrncyCode','accountbranchid','accountOpenDate','accountStatus','accountTypeId','productType','pledgeAmount','principalMaturity','originalAmount','timesRenewed','sanctionAmount','sanctionLevel','paymentGracePeriod','npaDate','lastPaymentDate','nomMinorGuard','activationRequestDate','businessRegNo','purposeCode','cifOfficer','permanentHoldIndicator','restrictionFlag','accountCloseDate','activationMode','accountRelation','cardNumber','coreBankRisk','cfRiskComment','overDraftOption','secondaryCustomerId','accountPurpose','sourceFunds','acctOpenMethod','beneficiary','beneficiaryComment','accomments','updateDate','accountBalance','balanceDate']
DICT_TXN = ['FAYDA_ID','Account_Number','Transaction_Type','Transaction_DateTime','Transaction_Amount','Current_Balance','Transaction _Currency','Transaction_Mode','Transaction_Branch_Id','Beneficiary_Bank_ID/Name','Beneficiary_Branch_ID/Name','Beneficiary_Account_Number','Drawee_Bank','Drawee_Account_Number','Card_Number','Country','Region_ID','Channel','Transaction_SourceofFunds','Transaction_Code','Transaction_Description','Transaction_ValueDate','Payment_Flag','BiCi','Transaction_mode_Reversal','SourceSystem_transaction_reference','Sender_to_Receiver_Info','toFundsComment','Exchange_rate','LCY_Equivalent','Purpose','Counter_Party_Name','Counter_Party_BankName','Counter_Party_SwiftCode','Counter_Party_Country','Node','Fee_Flag','Acquirer_Id','Maker_Id','Checker_Id','ATM_ID','POS_ID','Merchant_ID','Device_ID','Transaction_Reference']
norm = lambda s: re.sub(r'[\s_/]', '', s).lower()

def expr(col, dtype):
    c = f'"{col}"'
    if dtype == 'date':
        return f"to_char({c}, 'YYYY-MM-DD')"
    if dtype.startswith('timestamp'):  # Ethiopia is UTC+3 all year (no daylight saving)
        return f"to_char({c} AT TIME ZONE 'Africa/Addis_Ababa', 'YYYY-MM-DD\"T\"HH24:MI:SS') || '+03:00'"
    if dtype == 'numeric':
        return c if col == 'exchange_rate' else f'round({c}, 2)'
    return c

def build_select(cur, table, view, datecol, args):
    cur.execute("select column_name, data_type from information_schema.columns where table_schema='public' and table_name=%s order by ordinal_position", (view,))
    cols = cur.fetchall()
    if not cols: sys.exit(f'View {view} not found: run avmf_ctms_nbe_migration.sql first.')
    types = dict(cols)
    heads, exprs, unmatched = [], [], []
    use_dict = args.format == 'dictionary' and table in ('account', 'transaction')
    if use_dict:
        dictnames = DICT_ACCOUNT if table == 'account' else DICT_TXN
        ov = OVERRIDES_ACCOUNT if table == 'account' else OVERRIDES_TXN
        by_norm = {norm(c): c for c, _ in cols}
        rev_ov = {norm(v): k for k, v in ov.items()}
        for d in dictnames:
            col = rev_ov.get(norm(d)) or by_norm.get(norm(d))
            if col is None:
                unmatched.append(d); heads.append(d); exprs.append("''")
                continue
            heads.append(d)
            # Transaction_Reference must be a UUID: derive a stable one from the internal transaction id
            exprs.append(f"md5('avmf:' || \"{col}\")::uuid::text" if d == 'Transaction_Reference' else expr(col, types[col]))
    else:
        for c, t in cols:
            heads.append(c); exprs.append(expr(c, t))
    where = ''
    if datecol and (args.date_from or args.date_to):
        cond = []
        if args.date_from: cond.append(f"\"{datecol}\" >= '{args.date_from}'")
        if args.date_to:   cond.append(f"\"{datecol}\" < ('{args.date_to}'::date + 1)")
        where = ' WHERE ' + ' AND '.join(cond)
    select = f'SELECT {", ".join(f"{e} AS c{i}" for i, e in enumerate(exprs))} FROM public.{view}{where}'
    return heads, select, unmatched

def write_csv(cur, heads, select, path):
    n = 0
    with open(path, 'w', newline='', encoding='utf-8-sig') as f:  # BOM so Excel opens Amharic text correctly
        w = csv.writer(f); w.writerow(heads)
        with cur.copy(f"COPY ({select}) TO STDOUT WITH (FORMAT csv)") as cp:
            buf = b''
            for chunk in cp:
                buf += bytes(chunk)
            for row in csv.reader(io.StringIO(buf.decode('utf-8'))):
                w.writerow(row); n += 1
    try: os.chmod(path, 0o600)
    except OSError: pass
    return n

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--dsn', default=os.environ.get('DATABASE_URL'))
    ap.add_argument('--out', default=f'ctms_export_{datetime.date.today().isoformat()}')
    ap.add_argument('--format', choices=['questionnaire', 'dictionary'], default='questionnaire')
    ap.add_argument('--from', dest='date_from'); ap.add_argument('--to', dest='date_to')
    args = ap.parse_args()
    if not args.dsn: sys.exit('Set DATABASE_URL or pass --dsn.')
    for d in (args.date_from, args.date_to):
        if d: datetime.date.fromisoformat(d)
    os.makedirs(args.out, exist_ok=True)
    manifest = {'exported_at': datetime.datetime.now().astimezone().isoformat(timespec='seconds'), 'format': args.format,
                'from': args.date_from, 'to': args.date_to, 'tables': {}}
    with psycopg.connect(args.dsn) as conn, conn.cursor() as cur:
        cur.execute("select bank_id, bank_name from public.ctms_institution limit 1")
        inst = cur.fetchone(); manifest['institution'] = {'bank_id': inst[0], 'bank_name': inst[1]} if inst else None
        for table, (view, datecol) in VIEWS.items():
            heads, select, unmatched = build_select(cur, table, view, datecol, args)
            path = os.path.join(args.out, f'ctms_{table}.csv')
            n = write_csv(cur, heads, select, path)
            manifest['tables'][table] = {'file': os.path.basename(path), 'rows': n, 'columns': len(heads), 'dictionary_fields_without_a_source': unmatched}
            print(f'{table:12s} {n:>9,} rows  {len(heads):>3} columns  -> {path}' + (f'   (no source for: {", ".join(unmatched)})' if unmatched else ''))
        cur.execute("select ctms_table, field, rows_missing, rows_total from public.ctms_dq_summary order by 1, 2")
        dq = cur.fetchall()
        cur.execute("select ctms_table, field, rule, violations, rows_total from public.ctms_format_violations order by 1, 2")
        fv = cur.fetchall()
    with open(os.path.join(args.out, 'ctms_quality_report.csv'), 'w', newline='', encoding='utf-8-sig') as f:
        w = csv.writer(f); w.writerow(['check', 'ctms_table', 'field', 'rule', 'rows_affected', 'rows_total'])
        for t, fld, miss, tot in dq: w.writerow(['missing mandatory value', t, fld, '', miss, tot])
        for t, fld, rule, bad, tot in fv: w.writerow(['format violation', t, fld, rule, bad, tot])
    manifest['rows_missing_mandatory_value'] = sum(1 for r in dq if r[2]); manifest['format_rules_violated'] = sum(1 for r in fv if r[3])
    json.dump(manifest, open(os.path.join(args.out, 'manifest.json'), 'w'), indent=2)
    print('\nQuality report:', os.path.join(args.out, 'ctms_quality_report.csv'))
    for t, fld, miss, tot in dq:
        if miss: print(f'  MISSING  {t}.{fld}: {miss:,} of {tot:,} rows')
    for t, fld, rule, bad, tot in fv:
        if bad: print(f'  FORMAT   {t}.{fld} ({rule}): {bad:,} of {tot:,} rows')
    print('\nThe files contain personal data: keep them on a trusted machine and send them only through the channel CTMS specifies.')

if __name__ == '__main__':
    main()
