"""P5c candidate only: in-memory SQL fixture, not a deployed D1 migration."""
import sqlite3
import unittest

class CandidateNotice(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.db.row_factory = sqlite3.Row
        self.db.executescript("""
        PRAGMA foreign_keys=ON;
        CREATE TABLE players(id TEXT PRIMARY KEY, enabled INTEGER NOT NULL);
        CREATE TABLE accounts(player_id TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE, enabled INTEGER NOT NULL);
        CREATE TABLE candidate_notice(
          id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES accounts(player_id) ON DELETE CASCADE,
          title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 120),
          body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 2000),
          request_id TEXT NOT NULL UNIQUE,
          created INTEGER NOT NULL, expires INTEGER NOT NULL CHECK(expires>created),
          read_at INTEGER, hidden_at INTEGER, revoked_at INTEGER
        );
        CREATE INDEX owner_time ON candidate_notice(owner,created DESC,id);
        CREATE INDEX expires_time ON candidate_notice(expires);
        INSERT INTO players VALUES ('a',1),('b',1),('disabled',0);
        INSERT INTO accounts VALUES ('a',1),('b',1),('disabled',1);
        """)
        self.now = 100
        self.send("n1","a","r1")
        self.send("n2","b","r2")
        self.send("expired","a","r3",expires=99)
        self.send("disabled-notice","disabled","r4")

    def tearDown(self):
        self.db.close()

    def send(self, ident, owner, request, expires=200):
        self.db.execute("INSERT INTO candidate_notice(id,owner,title,body,request_id,created,expires) VALUES(?,?, 'Official fixture','Synthetic only',?,1,?)",(ident,owner,request,expires))

    def list_ids(self, owner):
        return [row["id"] for row in self.db.execute("""
          SELECT n.id FROM candidate_notice n
          JOIN accounts a ON a.player_id=n.owner AND a.enabled=1
          JOIN players p ON p.id=n.owner AND p.enabled=1
          WHERE n.owner=? AND n.expires>? AND n.hidden_at IS NULL AND n.revoked_at IS NULL
          ORDER BY n.created DESC,n.id LIMIT 20
        """,(owner,self.now))]

    def read(self, owner, ident, now):
        return self.db.execute("""
          UPDATE candidate_notice SET read_at=COALESCE(read_at,?)
          WHERE id=? AND owner=? AND expires>? AND hidden_at IS NULL AND revoked_at IS NULL
          AND EXISTS(SELECT 1 FROM accounts a JOIN players p ON p.id=a.player_id
            WHERE a.player_id=candidate_notice.owner AND a.enabled=1 AND p.enabled=1)
        """,(now,ident,owner,now)).rowcount

    def test_owner_visibility_and_expiration(self):
        self.assertEqual(self.list_ids("a"),["n1"])
        self.assertEqual(self.list_ids("b"),["n2"])
        self.assertEqual(self.list_ids("disabled"),[])
        self.assertEqual(self.list_ids("unknown"),[])
        self.db.execute("UPDATE accounts SET enabled=0 WHERE player_id='a'")
        self.assertEqual(self.list_ids("a"),[])
        self.assertEqual(self.read("a","n1",100),0)

    def test_read_owner_and_idempotence(self):
        self.assertEqual(self.read("b","n1",100),0)
        self.assertEqual(self.read("a","expired",100),0)
        self.assertEqual(self.read("a","n1",100),1)
        self.assertEqual(self.read("a","n1",120),1)
        self.assertEqual(self.db.execute("SELECT read_at FROM candidate_notice WHERE id='n1'").fetchone()[0],100)

    def test_hide_revoke_and_purge(self):
        self.db.execute("UPDATE candidate_notice SET hidden_at=100 WHERE id='n1' AND owner='a'")
        self.db.execute("UPDATE candidate_notice SET revoked_at=100 WHERE id='n2'")
        self.assertEqual(self.list_ids("a"),[])
        self.assertEqual(self.list_ids("b"),[])
        self.assertEqual(self.read("b","n2",101),0)
        self.db.execute("DELETE FROM candidate_notice WHERE expires<=?",(100,))
        self.assertIsNone(self.db.execute("SELECT id FROM candidate_notice WHERE id='expired'").fetchone())
        self.db.execute("DELETE FROM accounts WHERE player_id='a'")
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM candidate_notice WHERE owner='a'").fetchone()[0],0)

    def test_duplicate_request_rejected(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.send("another","b","r1")
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM candidate_notice").fetchone()[0],4)

if __name__ == "__main__":
    unittest.main()
