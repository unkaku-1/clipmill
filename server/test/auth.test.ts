import test from "node:test";
import assert from "node:assert/strict";
import { decryptSecret, encryptSecret, hashPassword, sha256, verifyPassword } from "../src/crypto";
import { escapeLdapFilter } from "../src/ldap";

test("scrypt password hash verifies and rejects the wrong password", () => {
  const stored = hashPassword("clipmill");
  assert.equal(verifyPassword("clipmill", stored), true);
  assert.equal(verifyPassword("clipmill!", stored), false);
  assert.equal(verifyPassword("clipmill", null), false);
  assert.equal(verifyPassword("clipmill", "garbage"), false);
});

test("session tokens are hashed, not stored raw", () => {
  assert.equal(sha256("abc"), sha256("abc"));
  assert.notEqual(sha256("abc"), sha256("abd"));
});

test("LDAP bind password round-trips through AES-GCM", () => {
  const encrypted = encryptSecret("super-secret", "test-key");
  assert.notEqual(encrypted, "super-secret");
  assert.equal(decryptSecret(encrypted, "test-key"), "super-secret");
  assert.equal(decryptSecret(encrypted, "wrong-key"), "");
});

test("legacy plaintext bind passwords still decrypt", () => {
  assert.equal(decryptSecret("plain-value", "test-key"), "plain-value");
});

test("LDAP filter escaping covers RFC 4515 metacharacters", () => {
  assert.equal(escapeLdapFilter("a*b(c)d\\e"), "a\\2ab\\28c\\29d\\5ce");
  assert.equal(escapeLdapFilter("normal.user"), "normal.user");
});