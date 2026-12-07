import { describe, expect, it } from 'vitest';
import {
  bindSqlParams,
  extractSqlFromLog,
  joinExtractedSqls,
  parseSearchIds,
  stripSqlComments,
} from '../packages/plugins/sql-helper/src/sql-log-helper.ts';

describe('sql-log-helper', () => {
  it('ignores ? inside block comments, line comments, and string literals when binding params', () => {
    const sql =
      "SELECT /* old = ? */ '?' AS q, -- line ?\n COL FROM TBL WHERE /* COMP_CD = ? */ WK.COMP_CD = ? AND STATUS = ?";
    const bound = bindSqlParams(sql, ['0000', '1']);
    expect(bound).toBe(
      "SELECT /* old = ? */ '?' AS q, -- line ?\n COL FROM TBL WHERE /* COMP_CD = ? */ WK.COMP_CD = '0000' AND STATUS = '1'"
    );
  });

  it('strips SQL comments while preserving quoted literals', () => {
    const sql =
      "SELECT /* cmt 1 */ '/* keep */ -- keep' AS txt, /* COMP_CD = ? */ WK.COMP_CD FROM WK_TBL -- trailing\nWHERE A = 1";
    const stripped = stripSqlComments(sql).replace(/\s+/g, ' ').trim();
    expect(stripped).toBe("SELECT '/* keep */ -- keep' AS txt, WK.COMP_CD FROM WK_TBL WHERE A = 1");
  });

  it('extracts INSERT SQL from log and skips ? inside comments (with and without removeComments)', () => {
    const log = [
      '2026/12/07 08:41:00,DEBUG,commons.dao.PreparedStatementEx,<init> ,CreatePreparedStatement id=4d6025c5 sql=INSERT INTO DT_RBT_KISO ( COMP_CD, SEQ_RB, INSERT_USER_ID ) SELECT /* 2026/12/02 HOANG.TM (S) */ /* COMP_CD, */ WK.COMP_CD, /* 2026/12/02 HOANG.TM (E) */ ? AS SEQ_RB, ? FROM /* WK_RBT_VL */ WK_RBT_VL WK WHERE /* COMP_CD = ? */ WK.COMP_CD = ? /* (E) */',
      '2026/12/07 08:41:00,INFO,commons.dao.PreparedStatementEx,executeUpdate ,PreparedStatement.execteUpdate() id=4d6025c5 params=[LONG:1:1][STRING:2:KAIB050010][STRING:3:0000]',
    ].join('\n');

    const withComments = extractSqlFromLog(log, '4d6025c5', { removeComments: false });
    expect(withComments).toContain('/* COMP_CD = ? */');
    expect(withComments).toContain("WK.COMP_CD = '0000'");
    expect(withComments).toContain("'1' AS SEQ_RB, 'KAIB050010'");

    const withoutComments = extractSqlFromLog(log, '4d6025c5', { removeComments: true });
    expect(withoutComments).not.toContain('/*');
    expect(withoutComments).not.toContain('*/');
    expect(withoutComments).toBe(
      "INSERT INTO DT_RBT_KISO ( COMP_CD, SEQ_RB, INSERT_USER_ID ) SELECT WK.COMP_CD, '1' AS SEQ_RB, 'KAIB050010' FROM WK_RBT_VL WK WHERE WK.COMP_CD = '0000'"
    );
  });

  it('parses comma-separated search IDs and deduplicates case-insensitively', () => {
    expect(parseSearchIds(' 3e44f2a5, 4e928fbf, 352ff4da, 3E44F2A5 , , 748741cb ')).toEqual([
      '3e44f2a5',
      '4e928fbf',
      '352ff4da',
      '748741cb',
    ]);
    expect(parseSearchIds('   ')).toEqual([]);
  });

  it('joins extracted SQL statements for Copy All while skipping empty or not-found entries', () => {
    const joined = joinExtractedSqls([
      'SELECT * FROM A WHERE ID = 1',
      '-- No SQL found for this ID',
      'INSERT INTO B VALUES (1);',
      '   ',
    ]);
    expect(joined).toBe('SELECT * FROM A WHERE ID = 1;\n\nINSERT INTO B VALUES (1);');
  });
});
