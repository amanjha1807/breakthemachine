import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => { process.env.JWT_SECRET ??= 'x'.repeat(40); });
import { findLine, parseReply, teachCode } from '../src/codeaudit/teach.js';
import { detectLanguage, languageId } from '../public/js/detectLanguage.js';
import { lineDiff } from '../public/js/pages/codeLesson.js';
import { CODE_MARK } from '../src/prompts.js';
import { codeReplyLang, isHinglish } from '../src/replyLanguage.js';
import { CodeAuditCreate } from '../src/schemas.js';

const SNIPPETS = {
  javascript: ['const express = require("express");\nconst app = express();\napp.get("/", (req, res) => res.send("hi"));', 'function add(a, b) {\n  return a + b;\n}\nconsole.log(add(1, 2));', 'let total = 0;\nfor (let i = 0; i <= items.length; i++) {\n  total += items[i].price;\n}',
    'import React from "react";\nexport default function App() {\n  return <div onClick={() => alert(1)}>Hi</div>;\n}', 'const password = "hunter2hunter2";'],
  typescript: ['interface User {\n  id: number;\n  name: string;\n}\nconst u: User = { id: 1, name: "a" };', 'export async function load(id: string): Promise<User> {\n  const res = await fetch(`/u/${id}`);\n  return res.json();\n}'],
  python: ['def add(a, b):\n    return a + b\n\nprint(add(1, 2))', 'for i in range(10):\n    print(i)', 'import os\nos.system("ls " + name)', 'x = input("n: ")\nif x > 5:\n    print("big")', 'cur.execute(f"SELECT * FROM t WHERE id = {x}")\nrows = cur.fetchall()\nfor r in rows:\n    print(r)'],
  java: ['public class Main {\n  public static void main(String[] args) {\n    int x = 5;\n    System.out.println("Hi " + x);\n  }\n}', 'String name = scanner.nextLine();\nif (name == "admin") {\n  System.out.println("welcome");\n}'],
  c: ['#include <stdio.h>\nint main() {\n  char buf[8];\n  gets(buf);\n  printf("%s", buf);\n  return 0;\n}'],
  cpp: ['#include <iostream>\nusing namespace std;\nint main() {\n  int a;\n  cin >> a;\n  cout << a << endl;\n  return 0;\n}', '#include <vector>\nint sum(const std::vector<int>& v) {\n  int s = 0;\n  for (int i = 0; i <= v.size(); i++) s += v[i];\n  return s;\n}'],
  csharp: ['using System;\nclass Program {\n  static void Main(string[] args) {\n    Console.WriteLine("Hi");\n  }\n}'],
  go: ['package main\n\nimport "fmt"\n\nfunc main() {\n  x := 5\n  fmt.Println(x)\n}'],
  rust: ['fn main() {\n    let mut v = vec![1, 2, 3];\n    v.push(4);\n    println!("{:?}", v);\n}'],
  php: ['<?php\n$id = $_GET["id"];\n$r = mysqli_query($c, "SELECT * FROM users WHERE id = $id");\necho $r;'],
  ruby: ['def greet(name)\n  puts "Hi #{name}"\nend\n\n[1, 2].each do |x|\n  puts x\nend'],
  kotlin: ['fun main() {\n    val name = "Asha"\n    println("Hi $name")\n}'],
  swift: ['import Foundation\nfunc greet(name: String) -> String {\n    return "Hi \\(name)"\n}\nprint(greet(name: "Asha"))'],
  sql: ['SELECT name, price\nFROM products\nWHERE price > 100\nORDER BY price;', 'CREATE TABLE users (\n  id INT PRIMARY KEY,\n  password VARCHAR(50)\n);'],
  html: ['<!DOCTYPE html>\n<html>\n<body>\n<script>\nconst x = 1;\nconsole.log(x);\n</script>\n</body>\n</html>', '<form action="/login">\n  <input name="pw">\n</form>'],
  css: ['.card {\n  color: red;\n  margin: 0 auto;\n}\n#top { display: flex; }'],
  shell: ['#!/bin/bash\nif [ -f "$1" ]; then\n  rm -rf $1\nfi'],
};

describe('finding the programming language', () => {
  for (const [id, list] of Object.entries(SNIPPETS)) {
    it.each(list)(`${id} %#`, code => expect(detectLanguage(code)).toBe(id));
  }
  it('does not guess when it sees nothing typical', () => {
    for (const x of ['', 'hello, how are you today?', undefined]) expect(detectLanguage(x)).toBe(null);
  });
  it('is quick on hostile input', () => {
    const t0 = performance.now();
    for (const part of ['a', ' ', '(', '{', 'a:', 'a:a ', 'let ', 'fn a(', 'interface A{', '@a.b\n', 'val a:', '\n', '\n ', '`', 'SELECT ', 'func a(b:', '<a ', 'public ', '.a ', 'class A']) detectLanguage(part.repeat(Math.ceil(5000 / part.length)));
    expect(performance.now() - t0).toBeLessThan(2000);
  });
  it('understands how an AI writes the name', () => {
    expect(['Python 3', 'JavaScript (Node.js)', 'C++', 'C#', 'golang', 'Bash'].map(languageId)).toEqual(['python', 'javascript', 'cpp', 'csharp', 'go', 'shell']);
    expect([null, 'Brainfuck'].map(languageId)).toEqual([null, null]);
  });
});

const CODE = 'import sqlite3\ndef find(name):\n    cur = sqlite3.connect("a.db").cursor()\n    cur.execute(f"SELECT * FROM users WHERE name = \'{name}\'")\n    return cur.fetchall()';
const FIXED = CODE.replace('f"SELECT * FROM users WHERE name = \'{name}\'"', '"SELECT * FROM users WHERE name = ?", (name,)');
const issue = extra => ({
  title: 'SQL injection', type: 'security', severity: 'low', line: 4, evidence: 'cur.execute(f"SELECT', cwe: 'CWE-89', scanner: [1], wrong: 'w', impact: 'i',
  concept: { name: 'Parameters', explain: 'e', example: 'x' }, fix: 'f', ...extra,
});
const reply = (issues, code = FIXED) => `${JSON.stringify({ language: 'Python', overview: 'Finds a user.', issues, walkthrough: [{ part: 'find', explain: 'x' }], remember: ['r'] })}\n${CODE_MARK}\n${code}`;
const ai = (text, cutOff = false) => vi.fn(async () => ({ text, cutOff, snapshot: 'test-model' }));

describe('the lesson', () => {
  it('teaches the mistake, gives the improved code and scans it again', async () => {
    const ask = ai(reply([issue()]));
    const r = await teachCode(CODE, { ask });
    expect(ask).toHaveBeenCalledTimes(1);
    expect(r.language).toBe('python');
    expect(r.findings).toHaveLength(1);
    // The severity is the scanner's, not the AI's "low".
    expect(r.findings[0]).toMatchObject({ line: 4, severity: 'critical', cwe: 'CWE-89', concept: { name: 'Parameters' }, alsoFoundBy: ['rules'] });
    expect(r.lesson).toMatchObject({ improved: FIXED, check: { before: 1, after: 0, broken: false }, languageName: 'Python' });
  });
  it('keeps scanner findings that the AI left out, and drops invented ones', async () => {
    const r = await teachCode(CODE, { ask: ai(reply([issue({ line: 2, evidence: 'eval(name)', scanner: [1] })])) });
    expect(r.lesson.rejected).toBe(1);
    expect(r.findings).toEqual([expect.objectContaining({ ruleId: 'sql-injection', source: 'rules' })]);
  });
  it('survives missing and wrong fields', async () => {
    const r = await teachCode(CODE, { ask: ai(reply([issue({ type: 'x', severity: null, concept: null, impact: 5, scanner: 'no' }), 'text', null])) });
    expect(r.findings.find(f => f.source === 'teacher')).toMatchObject({ type: 'bug', severity: 'medium', concept: { name: '', explain: '' }, impact: '' });
  });
  it('asks once more after an unreadable answer, then stops', async () => {
    const ask = ai('Sorry!');
    await expect(teachCode(CODE, { ask })).rejects.toMatchObject({ permanent: true });
    expect(ask).toHaveBeenCalledTimes(2);
  });
  it('does not repeat a request that was cut off, and says why', async () => {
    const ask = ai('{"language":"Python","over', true);
    await expect(teachCode(CODE, { ask })).rejects.toMatchObject({ userMessage: expect.stringContaining('too long') });
    expect(ask).toHaveBeenCalledTimes(1);
  });
  it('keeps the lesson but not half a program', async () => {
    const r = await teachCode(CODE, { ask: ai(reply([issue()]), true) });
    expect(r.findings).toHaveLength(1);
    expect(r.lesson).toMatchObject({ improved: null, cutOff: true, check: null });
  });
  it('notices improved code that no longer parses', async () => {
    const js = 'const a = 1;\nconsole.log(a);';
    const r = await teachCode(js, { ask: ai(reply([], 'const a = ;').replace('"Python"', '"JavaScript"')) });
    expect(r.lesson.check.broken).toBe(true);
  });
  describe('in Hinglish', () => {
    const hing = { wrong: 'User ka text seedha query mein jaata hai, isliye query badal sakti hai.', impact: 'Attacker saara data padh sakta hai.', fix: 'Ab value alag se bheji jaati hai.' };
    const eng = { wrong: 'The text of the user goes straight into the query, so it can change the query.', impact: 'An attacker can read all of the data.' };
    it('asks once more when the AI answered in English', async () => {
      const ask = vi.fn().mockResolvedValueOnce({ text: reply([issue(eng)]), snapshot: 'm' }).mockResolvedValueOnce({ text: reply([issue(hing)]), snapshot: 'm' });
      const r = await teachCode(CODE, { ask, replyLang: 'hinglish' });
      expect(ask).toHaveBeenCalledTimes(2);
      expect(r.findings[0].wrong).toBe(hing.wrong);
    });
    it('uses one request when the answer is right, and keeps an English lesson when the second try fails', async () => {
      const good = ai(reply([issue(hing)]));
      await teachCode(CODE, { ask: good, replyLang: 'hinglish' });
      expect(good).toHaveBeenCalledTimes(1);
      const ask = vi.fn().mockResolvedValueOnce({ text: reply([issue(eng)]), snapshot: 'm' }).mockRejectedValueOnce(new Error('limit'));
      expect((await teachCode(CODE, { ask, replyLang: 'hinglish' })).findings[0].wrong).toBe(eng.wrong);
      expect(ask).toHaveBeenCalledTimes(2);
    });
    it('is for the Hindi site too, and English stays English', () => {
      const from = l => codeReplyLang({ get: () => l });
      expect(['hi', 'hinglish', 'en', undefined].map(from)).toEqual(['hinglish', 'hinglish', 'en', 'en']);
    });
    it('tells Hinglish from English and Hindi', () => {
      expect(isHinglish(hing.wrong)).toBe(true);
      expect(isHinglish(eng.wrong)).toBe(false);
      expect(isHinglish('लूप 1 से शुरू होता है, इसलिए पहला आइटम छूट जाता है।')).toBe(false);
    });
  });
  it('is written in the language of the site', async () => {
    const ask = ai(reply([]));
    await teachCode(CODE, { ask, replyLang: 'hinglish' });
    expect(ask.mock.calls[0][0].system).toContain('Hinglish');
    expect(ask.mock.calls[0][0].system).not.toContain('plain, simple English');
  });
});

it('reads code with or without fences', () => {
  expect(parseReply(reply([], '```python\nx = 1\n```')).improved).toBe('x = 1');
  expect(parseReply(reply([], '    x = 1\n')).improved).toBe('    x = 1');
  expect(parseReply('{"overview":"a"}').improved).toBe(null);
});

it('corrects a line number that the AI miscounted', () => {
  const lines = ['a = 1', 'print(a)', '', 'print(b)'];
  expect(findLine(lines, 1, 'print(b)')).toBe(4);
  expect(findLine(lines, 99, '2: print(a)')).toBe(2);
  expect(findLine(lines, 2, 'eval(x)')).toBe(null);
});

it('compares two versions line by line', () => {
  expect(lineDiff('a\nb\nc', 'a\nx\nc\nd')).toEqual([[' ', 'a'], ['-', 'b'], ['+', 'x'], [' ', 'c'], ['+', 'd']]);
  expect(lineDiff('a\na', 'a')).toEqual([[' ', 'a'], ['-', 'a']]);
});

it('a lesson needs pasted code, and nobody sends a language', () => {
  expect(CodeAuditCreate.safeParse({ code: CODE, mode: 'teach' }).success).toBe(true);
  expect(CodeAuditCreate.safeParse({ files: [{ path: 'a.py', content: 'x' }], mode: 'teach' }).success).toBe(false);
  expect(CodeAuditCreate.safeParse({ code: CODE, language: 'python' }).success).toBe(false);
});
