//! 依使用者拖曳後的 id 順序重新排列清單(與平台無關,可單獨測試)。

/// 依 `ids` 的順序重排 `list`。`ids` 中不存在的 id 會被忽略;
/// 清單中有、但 `ids` 沒列到的項目維持原本相對順序並放在最後(避免前端資料過期時遺失項目)。
/// 回傳順序是否有變化。
pub fn apply_order<T>(list: &mut Vec<T>, ids: &[u64], id_of: impl Fn(&T) -> u64) -> bool {
    let before: Vec<u64> = list.iter().map(&id_of).collect();
    let mut rest: Vec<T> = std::mem::take(list);
    let mut seen = std::collections::HashSet::new();
    for id in ids {
        if !seen.insert(*id) {
            continue; // 重複的 id 只取第一次
        }
        if let Some(pos) = rest.iter().position(|x| id_of(x) == *id) {
            list.push(rest.remove(pos));
        }
    }
    list.append(&mut rest);
    list.iter().map(&id_of).collect::<Vec<_>>() != before
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(list: &[u64], ids: &[u64]) -> (Vec<u64>, bool) {
        let mut l = list.to_vec();
        let changed = apply_order(&mut l, ids, |x| *x);
        (l, changed)
    }

    #[test]
    fn reorders() {
        assert_eq!(run(&[1, 2, 3, 4], &[3, 1, 2, 4]), (vec![3, 1, 2, 4], true));
        assert_eq!(run(&[1, 2, 3], &[1, 2, 3]), (vec![1, 2, 3], false));
    }

    #[test]
    fn tolerates_stale_or_bad_ids() {
        // 前端少了一筆(例如剛新增):未列到的留在最後
        assert_eq!(run(&[1, 2, 3, 4], &[2, 1]), (vec![2, 1, 3, 4], true));
        // 前端多了已刪除的 id、或重複的 id:忽略
        assert_eq!(run(&[1, 2, 3], &[3, 9, 3, 1, 2]), (vec![3, 1, 2], true));
        assert_eq!(run(&[], &[1, 2]), (vec![], false));
    }
}
