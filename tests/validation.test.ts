import { describe,expect,it } from 'vitest';
import { authBody,bookBody,shareBody } from '../apps/api/src/validation';

describe('API request schemas',()=>{
  it('requires a valid email and password length',()=>{expect(authBody.safeParse({email:'a@example.com',password:'12345678'}).success).toBe(true);expect(authBody.safeParse({email:'bad',password:'short'}).success).toBe(false);});
  it('rejects invalid share scope and page number',()=>{expect(shareBody.safeParse({scope:'page',bookId:'b',page:1}).success).toBe(true);expect(shareBody.safeParse({scope:'page',bookId:'b',page:0}).success).toBe(false);});
  it('requires an object book and array of items',()=>{expect(bookBody.safeParse({book:{id:'b'},items:[]}).success).toBe(true);expect(bookBody.safeParse({book:null,items:'bad'}).success).toBe(false);});
});
