// A first-purchase snapshot stays in its original month after later renewals.
export function recordNewPurchase(db,id){
  db.prepare(`INSERT INTO new_purchase_history(member_id,email,customer_name,contact,family_name,joined_at,expires_at,plan_months,payment_status,amount,note,created_at)
    SELECT m.id,m.email,m.customer_name,m.contact,f.name,m.joined_at,m.expires_at,m.plan_months,m.payment_status,m.amount,m.note,?
    FROM members m JOIN families f ON f.id=m.family_id
    WHERE m.id=? AND m.membership_status='new' AND NOT EXISTS(SELECT 1 FROM new_purchase_history h WHERE h.member_id=m.id)`).run(new Date().toISOString(),id);
}

// Bù ngày cho khách (0.64.0): a Family that was down gives its customers extra days. The purchase date and the end
// date both move on by the same days (12/11–12/12 + 5 → 17/11–17/12); customers without an end date are left alone.
const shiftDay=(value,days)=>{if(!value)return value;const d=new Date(value+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);};
// ids (0.64.0): only the customers ticked in Sửa Family; null means every customer of the Family.
export function compensateFamily(db,familyId,days,ids=null){
  const rows=db.prepare("SELECT id,email,joined_at,expires_at FROM members WHERE family_id=? AND expires_at!='' ORDER BY id").all(familyId).filter(m=>!ids||ids.includes(m.id));
  const update=db.prepare('UPDATE members SET joined_at=?,expires_at=?,renewal_revision=renewal_revision+1 WHERE id=?');
  return rows.map(m=>{const joined=shiftDay(m.joined_at,days),expires=shiftDay(m.expires_at,days);update.run(joined,expires,m.id);return {email:m.email,old_expires_at:m.expires_at,expires_at:expires};});
}
