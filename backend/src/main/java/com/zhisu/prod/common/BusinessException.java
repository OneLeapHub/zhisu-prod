package com.zhisu.prod.common;

import lombok.Getter;

@Getter
public class BusinessException extends RuntimeException {
    private final int code;
    private final String bizCode;

    public BusinessException(String message) {
        this(400, null, message);
    }

    public BusinessException(int code, String message) {
        this(code, null, message);
    }

    public BusinessException(int code, String bizCode, String message) {
        super(message);
        this.code = code;
        this.bizCode = bizCode;
    }
}