package com.zhisu.prod.common;

import java.time.LocalDate;
import java.time.ZoneId;

/**
 * 系统业务日期统一以北京时间（Asia/Shanghai）为准。
 */
public final class BusinessDate {
    private static final ZoneId BEIJING = ZoneId.of("Asia/Shanghai");

    private BusinessDate() {
    }

    public static LocalDate todayDate() {
        return LocalDate.now(BEIJING);
    }

    public static String today() {
        return todayDate().toString();
    }
}