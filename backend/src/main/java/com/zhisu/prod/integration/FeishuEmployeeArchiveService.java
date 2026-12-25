package com.zhisu.prod.integration;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.zhisu.prod.archive.ArchiveRecord;
import com.zhisu.prod.archive.ArchiveRecordMapper;
import com.zhisu.prod.system.SettingService;
import com.zhisu.prod.sync.SyncLog;
import com.zhisu.prod.sync.SyncLogMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 飞书员工数据接入：集成中心每日 24:00 从飞书同步组织成员，本系统通过
 * accounts/profile-batch 拉取与本应用相关的飞书员工，写入「基础档案 → 人员档案」。
 * 只同步员工档案，不新建登录账号（登录仍走集成中心票据）。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class FeishuEmployeeArchiveService {
    public static final String SOURCE = "FEISHU_HUB";
    public static final String SEG = "person";
    private static final String ARCHIVE_CATEGORY = "飞书员工";
    private static final String SYNC_BY = "集成中心·飞书同步";
    private static final String STATUS_ACTIVE = "在岗";
    private static final String STATUS_INACTIVE = "已停用";
    private static final DateTimeFormatter MINUTE = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");

    private final HubClient hubClient;
    private final ArchiveRecordMapper archiveMapper;
    private final SyncLogMapper syncLogMapper;
    private final SettingService settingService;
    private final ObjectMapper objectMapper;

    public static String globalRoleLabel(String globalRole) {
        if (globalRole == null) return "";
        return switch (globalRole) {
            case "platform_admin_super" -> "平台超级管理员";
            case "platform_admin_onlyview" -> "平台只读观察员";
            case "platform_developer" -> "平台开发者";
            case "platform_admin" -> "平台管理员";
            default -> "";
        };
    }

    /**
     * 手动触发：从集成中心游标分页拉取本应用相关的飞书员工，覆盖写入人员档案。
     */
    public Map<String, Object> pullFromHub() {
        LocalDateTime startedAt = LocalDateTime.now();
        try {
            List<HubClient.Profile> profiles = fetchAllProfiles();
            return syncProfiles(profiles, startedAt);
        } catch (HubClient.HubApiException e) {
            writeSyncLog(startedAt, "FAILED", 0, 0, "从集成中心同步飞书员工失败：" + e.getMessage());
            throw e;
        } catch (Exception e) {
            log.warn("同步飞书员工异常: {}", e.getClass().getSimpleName());
            writeSyncLog(startedAt, "FAILED", 0, 0, "从集成中心同步飞书员工失败：集成中心服务暂不可用");
            throw new HubClient.HubApiException(503, "INTEG-2002", "集成中心服务暂不可用");
        }
    }

    private List<HubClient.Profile> fetchAllProfiles() {
        List<HubClient.Profile> profiles = new ArrayList<>();
        Set<String> seenCursors = new HashSet<>();
        String cursor = null;
        int pages = 0;
        do {
            HubClient.ProfileBatch batch = hubClient.profileBatch(cursor, 500);
            if (batch.accounts() != null) profiles.addAll(batch.accounts());
            pages++;
            cursor = batch.nextCursor();
        } while (cursor != null && !cursor.isBlank() && seenCursors.add(cursor) && pages < 200);
        return profiles;
    }

    /**
     * 把集成中心返回的账号（飞书成员）覆盖写入人员档案；重跑幂等，仅字段变化时追加变更记录。
     */
    public Map<String, Object> syncProfiles(java.util.Collection<HubClient.Profile> profiles, LocalDateTime startedAt) {
        LocalDateTime now = LocalDateTime.now();
        String nowStr = now.format(MINUTE);
        Map<String, HubClient.Profile> incoming = new LinkedHashMap<>();
        if (profiles != null) {
            for (HubClient.Profile p : profiles) {
                if (p != null && p.identityKey != null && !p.identityKey.isBlank()) {
                    incoming.put(p.identityKey.trim(), p);
                }
            }
        }

        int created = 0, updated = 0, unchanged = 0, deactivated = 0;

        // 已从集成中心同步过、但本次清单不再返回的员工 → 标记停用
        List<ArchiveRecord> existingRows = archiveMapper.selectList(Wrappers.<ArchiveRecord>lambdaQuery()
                .eq(ArchiveRecord::getSeg, SEG).orderByAsc(ArchiveRecord::getId));
        Map<String, ArchiveRecord> hubRows = new LinkedHashMap<>();
        for (ArchiveRecord row : existingRows) {
            ObjectNode node = parseNode(row.getPayload());
            if (node == null || !SOURCE.equals(node.path("dataSource").asText(""))) continue;
            hubRows.put(row.getBizId(), row);
            if (!incoming.containsKey(row.getBizId()) && !STATUS_INACTIVE.equals(row.getStatus())) {
                node.put("status", STATUS_INACTIVE);
                node.put("syncedAt", nowStr);
                node.put("updatedBy", SYNC_BY);
                node.put("updatedAt", nowStr);
                prependChange(node, nowStr, "状态", row.getStatus() == null ? "" : row.getStatus(), STATUS_INACTIVE);
                row.setStatus(STATUS_INACTIVE);
                row.setPayload(writeJson(node));
                row.setUpdatedAt(now);
                archiveMapper.updateById(row);
                deactivated++;
            }
        }

        for (HubClient.Profile p : incoming.values()) {
            ArchiveRecord existing = hubRows.get(p.identityKey);
            if (existing == null) {
                // 按 bizId 再查一次，避免遗漏（例如非集成中心来源的同名工号）
                existing = archiveMapper.selectOne(Wrappers.<ArchiveRecord>lambdaQuery()
                        .eq(ArchiveRecord::getSeg, SEG).eq(ArchiveRecord::getBizId, p.identityKey).last("LIMIT 1"));
            }
            boolean active = "active".equalsIgnoreCase(nz(p.status));
            String name = nz(p.displayName).isBlank() ? p.identityKey : nz(p.displayName);
            String position = nz(p.title).isBlank() ? globalRoleLabel(p.globalRole) : nz(p.title);
            String dept = nz(p.dept);
            String status = active ? STATUS_ACTIVE : STATUS_INACTIVE;

            if (existing == null) {
                ObjectNode node = objectMapper.createObjectNode();
                node.put("id", p.identityKey);
                node.put("identityKey", p.identityKey);
                node.put("name", name);
                node.put("position", position);
                node.put("workshop", dept);
                node.put("department", dept);
                node.put("team", "");
                node.put("shift", "");
                node.put("rest", "");
                node.put("status", status);
                node.put("globalRole", nz(p.globalRole));
                node.put("globalRoleLabel", globalRoleLabel(p.globalRole));
                node.put("standingDeveloper", p.standingDeveloper);
                node.put("standingGrant", p.standingGrant);
                node.put("source", ARCHIVE_CATEGORY);
                node.put("dataSource", SOURCE);
                node.put("syncedAt", nowStr);
                node.put("createdBy", SYNC_BY);
                node.put("createdAt", nowStr);
                node.put("updatedBy", SYNC_BY);
                node.put("updatedAt", nowStr);
                prependChange(node, nowStr, "档案创建", "—", "从集成中心同步飞书员工 " + name);

                ArchiveRecord record = new ArchiveRecord();
                record.setSeg(SEG);
                record.setBizId(p.identityKey);
                record.setName(name);
                record.setCategory(ARCHIVE_CATEGORY);
                record.setStatus(status);
                record.setPayload(writeJson(node));
                record.setCreatedAt(now);
                record.setUpdatedAt(now);
                archiveMapper.insert(record);
                created++;
                continue;
            }

            ObjectNode node = parseNode(existing.getPayload());
            if (node == null) node = objectMapper.createObjectNode();
            String oldName = nz(node.path("name").asText(existing.getName()));
            String oldPosition = nz(node.path("position").asText(""));
            String oldDept = nz(node.path("workshop").asText(""));
            String oldStatus = nz(existing.getStatus());

            boolean changed = false;
            changed |= recordChange(node, nowStr, "姓名", oldName, name);
            changed |= recordChange(node, nowStr, "岗位", oldPosition, position);
            changed |= recordChange(node, nowStr, "部门", oldDept, dept);
            changed |= recordChange(node, nowStr, "状态", oldStatus, status);

            boolean metaChanged = changed
                    || !nz(node.path("globalRole").asText("")).equals(nz(p.globalRole))
                    || node.path("standingDeveloper").asBoolean(false) != p.standingDeveloper
                    || node.path("standingGrant").asBoolean(false) != p.standingGrant;
            if (!metaChanged) {
                unchanged++;
                continue;
            }

            node.put("id", p.identityKey);
            node.put("identityKey", p.identityKey);
            node.put("name", name);
            node.put("position", position);
            node.put("workshop", dept);
            node.put("department", dept);
            if (!node.has("team")) node.put("team", "");
            if (!node.has("shift")) node.put("shift", "");
            if (!node.has("rest")) node.put("rest", "");
            node.put("status", status);
            node.put("globalRole", nz(p.globalRole));
            node.put("globalRoleLabel", globalRoleLabel(p.globalRole));
            node.put("standingDeveloper", p.standingDeveloper);
            node.put("standingGrant", p.standingGrant);
            node.put("source", ARCHIVE_CATEGORY);
            node.put("dataSource", SOURCE);
            node.put("syncedAt", nowStr);
            node.put("updatedBy", SYNC_BY);
            node.put("updatedAt", nowStr);

            existing.setName(name);
            existing.setCategory(ARCHIVE_CATEGORY);
            existing.setStatus(status);
            existing.setPayload(writeJson(node));
            existing.setUpdatedAt(now);
            archiveMapper.updateById(existing);
            updated++;
        }

        int total = incoming.size();
        String message = "已从集成中心同步飞书员工：共 " + total + " 人，新增 " + created + " 人，更新 " + updated
                + " 人，停用 " + deactivated + " 人";
        writeSyncLog(startedAt, "SUCCESS", total, created + updated + unchanged, message);
        settingService.put("feishuEmployeeLastSync", nowStr, "飞书员工最近同步时间");
        settingService.put("feishuEmployeeLastSyncMessage", message, "飞书员工最近同步结果");

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("message", message);
        result.put("total", total);
        result.put("created", created);
        result.put("updated", updated);
        result.put("unchanged", unchanged);
        result.put("deactivated", deactivated);
        result.put("syncedAt", nowStr);
        log.info("飞书员工档案同步完成: {}", result);
        return result;
    }

    private boolean recordChange(ObjectNode node, String at, String field, String before, String after) {
        String b = before == null ? "" : before;
        String a = after == null ? "" : after;
        if (b.equals(a)) return false;
        prependChange(node, at, field, b, a);
        return true;
    }

    private void prependChange(ObjectNode node, String at, String field, String before, String after) {
        ArrayNode changes = node.withArray("changes");
        ObjectNode item = objectMapper.createObjectNode();
        item.put("at", at);
        item.put("by", SYNC_BY);
        item.put("field", field);
        item.put("before", before == null ? "" : before);
        item.put("after", after == null ? "" : after);
        ArrayNode next = objectMapper.createArrayNode();
        next.add(item);
        next.addAll(changes);
        node.set("changes", next);
    }

    private ObjectNode parseNode(String payload) {
        if (payload == null || payload.isBlank()) return null;
        try {
            var node = objectMapper.readTree(payload);
            return node instanceof ObjectNode obj ? obj : null;
        } catch (Exception e) {
            return null;
        }
    }

    private String writeJson(ObjectNode node) {
        try {
            return objectMapper.writeValueAsString(node);
        } catch (Exception e) {
            return node.toString();
        }
    }

    private void writeSyncLog(LocalDateTime startedAt, String status, int total, int success, String message) {
        try {
            SyncLog logRow = new SyncLog();
            logRow.setSource(SOURCE);
            logRow.setDirection("pull");
            logRow.setStatus(status);
            logRow.setTotalCount(total);
            logRow.setSuccessCount(success);
            logRow.setMessage(message);
            logRow.setStartedAt(startedAt);
            logRow.setFinishedAt(LocalDateTime.now());
            syncLogMapper.insert(logRow);
        } catch (Exception e) {
            log.warn("写入飞书员工同步日志失败: {}", e.getMessage());
        }
    }

    private String nz(String s) {
        return s == null ? "" : s.trim();
    }
}